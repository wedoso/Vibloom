import { app, BrowserWindow, net, protocol, session } from "electron";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const profile = await mkdtemp(path.join(tmpdir(), "vibloom-companions-"));
const output = path.join(root, "outputs/companion-smoke");
app.setPath("userData", profile);
app.on("window-all-closed", () => {});
protocol.registerSchemesAsPrivileged([{ scheme: "vibloom", privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true,
} }]);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let window;
let expectLoadFailure = false;
const errors = [];
async function smoke() {
  const timer = setTimeout(() => { console.error("Companion smoke test timed out"); app.exit(1); }, 150000);
  try {
    await app.whenReady();
    await mkdir(output, { recursive: true });
    protocol.handle("vibloom", (request) => {
      const file = path.resolve(root, "dist", `.${new URL(request.url).pathname}`);
      if (!file.startsWith(`${path.join(root, "dist")}${path.sep}`)) return new Response("Not found", { status: 404 });
      return net.fetch(pathToFileURL(file).href);
    });
    window = new BrowserWindow({ width: 1440, height: 1000, show: process.env.CI === "true",
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    window.webContents.setAudioMuted(true);
    window.webContents.on("console-message", (event) => {
      if ((event.level === "error" || event.level === 3) && !expectLoadFailure) errors.push(event.message);
    });
    const run = (code) => window.webContents.executeJavaScript(code, true);
    const waitFor = async (condition, label) => {
      for (let attempt = 0; attempt < 160; attempt += 1) {
        if (await run(condition)) return;
        await delay(100);
      }
      throw new Error(`Timed out: ${label}`);
    };
    const ready = (id) => waitFor(`document.querySelector('.live2d-stage[data-companion="${id}"][data-status="ready"]') && document.querySelectorAll('canvas.live2d-canvas').length === 1 && document.querySelector('canvas.live2d-canvas').style.visibility !== 'hidden'`, `${id} rendered`);
    const select = (id) => run(`(()=>{document.querySelector('[aria-label="Music companion"]').click();document.querySelector('[role=option][data-value="'+${JSON.stringify(id)}+'"]').click();})()`);
    const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const capture = async (name) => {
      await waitFor(`getComputedStyle(document.querySelector('.live2d-host')).opacity === '1'`, "companion fade complete for screenshot");
      await writeFile(path.join(output, `${name}.png`), (await window.webContents.capturePage()).toPNG());
    };
    const position = () => run(`Number(document.querySelector('[aria-label="Playback position"]').value)`);
    const playing = () => run(`Boolean(document.querySelector('button[aria-label="Pause"]'))`);
    const theme = () => run(`(() => {
      const style = getComputedStyle(document.querySelector('.library-app'));
      return { background: style.backgroundImage, ink: style.color,
        accent: style.getPropertyValue('--library-accent').trim(),
        heading: getComputedStyle(document.querySelector('h1')).fontFamily };
    })()`);
    await window.loadURL("vibloom://app/index.html");
    await ready("hong-xi");
    // The supplied export lists ARKit channels but leaves them unbound. Check
    // actual geometry, so ID presence can never be mistaken for richer vowels.
    const mouthBindings = await run(`(async () => {
      const moc = Live2DCubismCore.Moc.fromArrayBuffer(await (await fetch('/live2d/hong-xi/yuql216.moc3')).arrayBuffer());
      const model = Live2DCubismCore.Model.fromMoc(moc), p = model.parameters, result = {};
      try {
        for (const id of ['ParamMouthOpenY','ParamMouthForm','Mouthfunnel','MouthPuckerWiden','Jawopen']) {
          const index = p.ids.indexOf(id); if (index < 0) throw new Error('Missing mouth parameter: ' + id);
          p.values.set(p.defaultValues); p.values[p.ids.indexOf('ParamMouthOpenY')] = .7;
          p.values[index] = p.minimumValues[index]; model.update();
          const before = model.drawables.vertexPositions.map(v => v.slice());
          p.values[index] = p.maximumValues[index]; model.update();
          result[id] = before.some((vertices, i) => vertices.some((v, j) => Math.abs(v - model.drawables.vertexPositions[i][j]) > 1e-6));
        }
      } finally { model.release(); moc._release(); }
      return result;
    })()`);
    assert.deepEqual(mouthBindings, {ParamMouthOpenY:true,ParamMouthForm:true,Mouthfunnel:false,MouthPuckerWiden:false,Jawopen:false});
    console.log('PASS bundled Hong Xi geometry confirms the two-axis rig and unbound advanced channels');
    assert.equal(await run(`document.querySelector('[aria-label="Music companion"]').value`), "hong-xi", "fresh libraries start with Hong Xi");
    await select("hiyori");
    await ready("hiyori");
    const hiyoriTheme = await theme();
    await click('[aria-label="Interact with Hiyori"]');
    await waitFor(`document.querySelector('.live2d-stage').dataset.gesture === 'hello'`, "Hiyori greeting starts");
    await capture("hiyori-welcome-greeting");
    await waitFor(`document.querySelector('.companion-greeting').textContent.includes('Say hello')`, "Hiyori greeting finishes");
    console.log("PASS Hiyori authored welcome greeting");
    await run(`(() => {
      const createModel = Live2DCubismCore.Model.fromMoc;
      Live2DCubismCore.Model.fromMoc = function(...args) {
        const model = createModel.apply(this, args), update = model.update;
        const probe = window.__poseProbe = { eyeMin: 1, eyeMax: 0, gazeMin: 1, gazeMax: -1, maxima: {}, current: {} };
        model.update = function(...args) {
          const values = model.parameters.values, ids = model.parameters.ids;
          const eye = values[ids.indexOf('ParamEyeLOpen')], gaze = values[ids.indexOf('ParamEyeBallX')];
          for (const id of ['Param31', 'Param32', 'ParamEyeLSmile', 'Param_Angle_Rotation9', 'Param_Angle_Rotation13']) { const value = values[ids.indexOf(id)]; probe.maxima[id] = Math.max(probe.maxima[id] || 0, value); probe.current[id] = value; }
          probe.gaze = gaze;
          probe.eyeMin = Math.min(probe.eyeMin, eye); probe.eyeMax = Math.max(probe.eyeMax, eye);
          probe.gazeMin = Math.min(probe.gazeMin, gaze); probe.gazeMax = Math.max(probe.gazeMax, gaze);
          return update.apply(this, args);
        };
        return model;
      };
    })()`);
    await select("hong-xi");
    await ready("hong-xi");
    const hongXiTheme = await theme();
    assert.notEqual(hongXiTheme.background, hiyoriTheme.background);
    assert.equal(hongXiTheme.heading, hiyoriTheme.heading, "model themes share heading typography");
    await select("hiyori"); await ready("hiyori");
    assert.deepEqual(await theme(), hiyoriTheme, "returning to Hiyori restores the original theme");
    await select("hong-xi"); await ready("hong-xi");
    await run(`window.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 0 }));`);
    await waitFor(`Math.abs(window.__poseProbe.gaze) > 0.08`, "gaze follows first pointer position");
    const firstGaze = await run(`window.__poseProbe.gaze`);
    await run(`window.dispatchEvent(new PointerEvent('pointermove', { clientX: innerWidth, clientY: innerHeight }));`);
    await waitFor(`Math.abs(window.__poseProbe.gaze - ${firstGaze}) > 0.1`, "gaze follows opposite pointer position");
    await waitFor(`window.__poseProbe.eyeMin < 0.5 && window.__poseProbe.eyeMax > 0.9`, "Hong Xi blinks");
    await waitFor(`document.querySelector('.live2d-stage').dataset.gesture`, "ambient welcome gesture");
    const gestureBefore = await run(`document.querySelector('.live2d-stage').dataset.gesture`);
    const point = await run(`(() => { const button = document.querySelector('.companion-greeting'); const r = button.getBoundingClientRect(); const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2); return { x, y, hittable: button.contains(document.elementFromPoint(x, y)) }; })()`);
    assert.ok(point.hittable, "Say hello is not covered by another element");
    window.webContents.sendInputEvent({ type: "mouseDown", x: point.x, y: point.y, button: "left", clickCount: 1 });
    window.webContents.sendInputEvent({ type: "mouseUp", x: point.x, y: point.y, button: "left", clickCount: 1 });
    await delay(200);
    assert.equal(await run(`document.querySelector('.companion-greeting').textContent.trim()`), "Hello!");
    assert.notEqual(await run(`document.querySelector('.live2d-stage').dataset.gesture`), gestureBefore, "physical click promptly replaces ambient gesture");
    await waitFor(`document.querySelector('.companion-greeting').textContent.includes('Say hello')`, "greeting finishes");
    console.log("PASS Say hello hit target, immediate reaction and feedback");
    await capture("hong-xi-welcome");
    console.log("PASS both welcome models render");

    // Import through the actual file input, using deterministic PCM audio and LRC.
    await run(`(() => {
      window.__sourceStarts = 0;
      const originalStart = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) { window.__sourceStarts++; return originalStart.apply(this, args); };
      window.__testWav = (name, hz) => {
        const rate = 8000, samples = rate * 120, bytes = new ArrayBuffer(44 + samples * 2), view = new DataView(bytes);
        const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
        text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
        text(36, 'data'); view.setUint32(40, samples * 2, true);
        for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.sin(i / rate * hz * Math.PI * 2) * (0.15 + 0.6 * Math.exp(-(i / rate % 0.6) * 16)) * 16000, true);
        return new File([bytes], name, { type: 'audio/wav', lastModified: 1 });
      };
      const transfer = new DataTransfer();
      transfer.items.add(window.__testWav('Companion test.wav', 220));
      transfer.items.add(window.__testWav('Queue test.wav', 330));
      transfer.items.add(new File(['[00:00.00]Together with the music\\n[00:05.00]Keep the same clock\\n[00:20.00]Still listening\\n[00:30.00]Another verse\\n[00:40.00]The chorus\\n[00:50.00]One more line\\n[01:00.00]Still together\\n[01:10.00]Keep listening'], 'Companion test.lrc', { type: 'text/plain' }));
      const input = document.querySelector('input[type="file"][multiple]'); input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(`document.querySelector('#import-title')?.textContent === 'Import complete'`, "audio imported");
    await capture("hong-xi-import");
    await click('[aria-label="Close import summary"]');
    await ready("hong-xi");
    await waitFor(`document.querySelector('.transport-play') && !document.querySelector('.transport-play').disabled`, "transport ready");
    if (!await playing()) await click('.transport-play');
    await waitFor(`document.querySelector('button[aria-label="Pause"]') && Number(document.querySelector('[aria-label="Playback position"]').value) > 0.5`, "playback starts");
    await click('[aria-label="Music companion"]');
    await waitFor(`document.querySelector('.companion-selector .styled-select-menu:popover-open')`, "companion menu opens during playback");
    await run(`(() => {
      const viewport = document.querySelector('.console-lower .library-lyrics-viewport');
      if (!viewport || viewport.scrollHeight <= viewport.clientHeight) throw new Error('Lyrics must overflow for the scroll regression');
      window.__lyricsScrolled = false;
      viewport.addEventListener('scroll', () => { window.__lyricsScrolled = true; }, { once: true });
      viewport.scrollTo({ top: viewport.scrollTop > 0 ? 0 : 40, behavior: 'instant' });
    })()`);
    await waitFor(`window.__lyricsScrolled`, "lyrics actually scroll");
    assert.ok(await run(`Boolean(document.querySelector('.companion-selector .styled-select-menu:popover-open'))`), "lyrics scrolling cannot dismiss the model menu");
    const modelOption = await run(`(() => {
      const option = document.querySelector('.companion-selector [role="option"][data-value="hiyori"]'), r = option.getBoundingClientRect();
      return { x: Math.round(r.x + 12), y: Math.round(r.y + r.height / 2) };
    })()`);
    window.webContents.sendInputEvent({ type: "mouseDown", ...modelOption, button: "left", clickCount: 1 });
    window.webContents.sendInputEvent({ type: "mouseUp", ...modelOption, button: "left", clickCount: 1 });
    await ready("hiyori");
    assert.equal(await run(`document.querySelector('[aria-label="Music companion"]').getAttribute('aria-expanded')`), "false");
    console.log("PASS model menu survives lyrics scrolling and accepts a physical option click");
    await run(`(() => { const transfer = new DataTransfer(); transfer.items.add(window.__testWav('Mix B.wav', 440)); const input = document.querySelector('input[type="file"]:not([multiple]):not([accept^=".lrc"])'); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor(`document.querySelector('.source-switch-comparison:not(:disabled)')`, "comparison ready");
    for (const source of ["a", "b"]) {
      await click(`.source-switch-${source === "a" ? "original" : "comparison"}`);
      await waitFor(`(() => {
        const color = getComputedStyle(document.querySelector('.waveform-source-${source} .waveform-bars i')).backgroundColor;
        return color === getComputedStyle(document.querySelector('.waveform-card.is-active .source-selector')).backgroundColor
          && color === getComputedStyle(document.querySelector('.stage-source-indicator > span.is-active')).backgroundColor
          && color === getComputedStyle(document.querySelector('.source-switch-thumb')).backgroundColor;
      })()`, "audible source color settles consistently across waveform, stage and transport");
    }
    const before = await position();
    const starts = await run("window.__sourceStarts");
    for (const id of ["hiyori", "hong-xi", "hiyori", "hong-xi"]) {
      await select(id); await ready(id);
      assert.equal(await playing(), true);
      assert.equal(await run(`document.querySelector('.source-switch-comparison:not(:disabled)').getAttribute('aria-pressed')`), "true");
    }
    assert.equal(await run("window.__sourceStarts"), starts, "switching companions must not restart audio sources");
    assert.ok(await position() > before, "playhead keeps advancing");
    assert.ok(await run(`document.querySelector('.library-lyrics')?.textContent.includes('Keep the same clock')`));
    await capture("hong-xi-comparison");
    console.log("PASS A/B, lyrics and uninterrupted audio during model switching");

    await click('[title="Toggle automatic phrase-level framing"]');
    assert.equal(await run(`document.querySelector('[title="Toggle automatic phrase-level framing"]').getAttribute('aria-pressed')`), "true");
    const cameraBounds = () => run(`Array.from(document.querySelectorAll('.camera-capsule, .camera-capsule button, .camera-zoom'), node => {
      const { x, y, width, height } = node.getBoundingClientRect();
      return [x, y, width, height];
    })`);
    const beforeZoom = await cameraBounds();
    await run(`document.querySelector('.live2d-host').dispatchEvent(new WheelEvent('wheel', { deltaY: -60, bubbles: true, cancelable: true }));`);
    assert.equal(await run(`document.querySelector('[title="Toggle automatic phrase-level framing"]').getAttribute('aria-pressed')`), "false");
    await waitFor(`(() => {
      const readout = document.querySelector('.camera-zoom.is-visible');
      return readout?.textContent.endsWith('%') && Number(getComputedStyle(readout).opacity) > .98;
    })()`, "camera zoom readout fades in");
    assert.deepEqual(await cameraBounds(), beforeZoom, "showing zoom leaves the camera controls in place");
    await waitFor(`getComputedStyle(document.querySelector('.camera-zoom')).visibility === 'hidden'`, "camera zoom readout fades out");
    assert.deepEqual(await cameraBounds(), beforeZoom, "hiding zoom leaves the camera controls in place");
    await click('[aria-label="Wide full-body framing"]');
    await delay(700);
    await capture("hong-xi-wide");
    await select("hiyori"); await ready("hiyori");
    assert.ok(await run(`document.querySelector('[aria-label="Wide full-body framing"]').classList.contains('is-active')`));
    await capture("hiyori-comparison");
    await select("hong-xi"); await ready("hong-xi");
    await click('[aria-label="Portrait upper-body framing"]');
    await click('[aria-label="Focus mode (F)"]');
    await waitFor(`document.querySelector('.is-library-focus') && !document.documentElement.classList.contains('is-scene-transitioning')`, "focus transition");
    await capture("hong-xi-focus");
    await click('[aria-label="Exit focus mode (F or Escape)"]');
    await delay(1100);
    await click('button[title="Library"]');
    await delay(1100);
    assert.equal(await run(`document.querySelectorAll('.track-table .track-index').length`), 2);
    assert.equal(await run(`document.querySelectorAll('.queue-list > div').length`), 2);
    await capture("hong-xi-library");
    await click('button[title="Queue"]');
    await delay(650);
    await capture("hong-xi-queue");
    await click('[aria-label="Close queue"]');
    await click('button[title="Storage"]');
    await delay(650);
    await capture("hong-xi-storage");
    await click('.storage-actions .is-destructive');
    await waitFor(`document.querySelector('.confirm-dialog')`, "reset confirmation visible");
    await delay(100);
    await capture("hong-xi-confirm");
    await click('.confirm-dialog button:not(.confirm-destructive)');
    await click('[aria-label="Close storage"]');

    // Exercise the real update UI without relying on a network request/release.
    await run(`(() => {
      const originalFetch = window.fetch;
      window.fetch = (input, ...args) => String(input).includes('api.github.com/repos/wedoso/Vibloom/releases/latest')
        ? Promise.resolve(new Response(JSON.stringify({ tag_name: document.querySelector('.brand-version').textContent.trim() }), { status: 200 }))
        : originalFetch(input, ...args);
    })()`);
    for (const id of ["hong-xi", "hiyori"]) {
      await select(id); await ready(id);
      await click('.brand-version');
      await waitFor(`document.querySelector('.update-orb.is-current')`, "update dialog ready");
      await delay(350);
      assert.ok(await run(`(() => {
        const rect = document.querySelector('.update-backdrop').getBoundingClientRect();
        const dialog = document.querySelector('.update-dialog').getBoundingClientRect();
        return Math.abs(rect.height - innerHeight) < 1 && Math.abs(rect.width - innerWidth) < 1
          && dialog.top >= 0 && dialog.bottom <= innerHeight;
      })()`), "update dialog covers the viewport instead of being confined to the header");
      await capture(`${id}-update`);
      await click('[aria-label="Close update window"]');
    }
    await select("hong-xi"); await ready("hong-xi");
    await click('button[title="Player"]');
    await delay(1100);
    await click('[aria-label="Pause"]');
    const paused = await position();
    await select("hiyori"); await ready("hiyori");
    await click('[aria-label="Interact with Hiyori"]');
    await waitFor(`document.querySelector('.live2d-stage').dataset.gesture === 'hello'`, "paused Hiyori greeting starts");
    await waitFor(`document.querySelector('[aria-label="Interact with Hiyori"]').textContent.includes('React') && !document.querySelector('[aria-label="Interact with Hiyori"]').textContent.includes('Reacting')`, "paused Hiyori greeting completes");
    assert.equal(await playing(), false);
    assert.ok(Math.abs(await position() - paused) < .05);
    await select("hong-xi");
    assert.equal(await run(`document.querySelector('.live2d-stage').dataset.companion`), "hiyori", "outgoing model survives fade-out");
    assert.ok(await run(`document.querySelector('.live2d-stage').classList.contains('is-switching-companion')`));
    await ready("hong-xi");
    assert.equal(await playing(), false);
    assert.ok(Math.abs(await position() - paused) < 0.05);
    console.log("PASS cameras, focus, library, queue and paused position");

    const startsBeforeReactions = await run("window.__sourceStarts");
    for (const name of ["hello", "shy", "sparkle", "bliss"]) {
      await click('[aria-label="Interact with Hong Xi"]');
      await delay(1300);
      await capture(`hong-xi-reaction-${name}`);
      await waitFor(`document.querySelector('.live2d-stage').dataset.gesture === ""`, "manual reaction returns to idle");
    }
    assert.ok(await run(`window.__poseProbe.maxima.Param31 > 0.5 && window.__poseProbe.maxima.Param32 > 0.9 && window.__poseProbe.maxima.ParamEyeLSmile > 0.9`), "blush, star eyes and smiling expressions reach the rendered model");
    assert.ok(await run(`Math.abs(window.__poseProbe.current.Param31) < 0.01 && Math.abs(window.__poseProbe.current.Param32) < 0.01 && Math.abs(window.__poseProbe.current.ParamEyeLSmile) < 0.01`), "expressions return to neutral");
    assert.equal(await run("window.__sourceStarts"), startsBeforeReactions);
    assert.equal(await playing(), false);
    console.log("PASS personality reactions, expression reset and unchanged paused audio");

    for (let i = 0; i < 12; i++) { await select(i % 2 ? "hong-xi" : "hiyori"); await delay(35); }
    await ready("hong-xi");
    await delay(600);
    await window.loadURL("vibloom://app/index.html");
    await ready("hong-xi");
    assert.equal(await run(`document.querySelector('[aria-label="Music companion"]').value`), "hong-xi");
    assert.equal((await theme()).background, hongXiTheme.background, "saved model restores its complete theme");
    assert.ok(await run(`document.querySelector('.has-library') !== null`));
    window.setSize(390, 844);
    await delay(1000);
    assert.ok(await run(`document.documentElement.scrollWidth <= window.innerWidth`), "mobile layout fits viewport");
    await capture("hong-xi-mobile");
    window.setSize(1440, 1000);
    console.log("PASS rapid switching, saved selection, restored library and mobile layout");

    // A failed model load must leave the player usable and release its canvas.
    await select("hiyori"); await ready("hiyori");
    expectLoadFailure = true;
    session.defaultSession.webRequest.onBeforeRequest({ urls: ["vibloom://app/live2d/hong-xi/*"] }, (_details, callback) => callback({ cancel: true }));
    await select("hong-xi");
    await waitFor(`document.querySelector('.model-error')`, "failed model error UI");
    assert.equal(await run(`document.querySelectorAll('canvas.live2d-canvas').length`), 0);
    await click('.transport-play');
    const failedModelPosition = await position();
    await delay(500);
    assert.ok(await position() > failedModelPosition, "audio works even when the model fails");
    session.defaultSession.webRequest.onBeforeRequest(null);
    await click('.model-error button');
    await ready("hong-xi");
    expectLoadFailure = false;
    assert.deepEqual(errors, [], "no unexpected renderer errors");
    console.log(`PASS load failure cleanup and retry; screenshots: ${output}`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    clearTimeout(timer);
    window?.destroy();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
    app.exit(process.exitCode || 0);
  }

}
void smoke();
