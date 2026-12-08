/* eSilent 3D-Viewer – ohne externe Bibliotheken, ohne Drittanbieter-Server.
   Lädt Modelle im ESM1-Format (int16-Positionen in mm, Farbe je Dreieck) und zeigt sie drehbar per WebGL.
   Einbindung: <button class="js-3d" data-model="…/x.bin" data-target="ID der figure" data-hint="Ziehen zum Drehen">… */
(function () {
  'use strict';
  function perspective(fovy, a, n, f) {
    var t = 1 / Math.tan(fovy / 2), nf = 1 / (n - f);
    return [t / a, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0];
  }
  function lookAt(e, c, u) {
    var z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), x = norm(cross(u, z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, e), -dot(y, e), -dot(z, e), 1];
  }
  function mul(a, b) { var o = new Array(16), i, j, k, s; for (i = 0; i < 4; i++) for (j = 0; j < 4; j++) { s = 0; for (k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  var VS = 'attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 m;varying vec3 vn;varying vec3 vc;varying vec3 vp;' +
    'void main(){vn=n;vc=c;vp=p;gl_Position=m*vec4(p,1.0);}';
  var FS = 'precision mediump float;varying vec3 vn;varying vec3 vc;varying vec3 vp;uniform vec3 e;' +
    'void main(){vec3 n=normalize(vn);if(dot(n,e-vp)<0.0)n=-n;' +
    'vec3 l1=normalize(vec3(0.35,-0.8,0.85));vec3 l2=normalize(vec3(-0.6,0.5,0.4));' +
    'float d=max(dot(n,l1),0.0)*0.72+max(dot(n,l2),0.0)*0.22;float sky=0.32+0.18*(0.5+0.5*n.z);' +
    'vec3 col=vc*(sky+d);gl_FragColor=vec4(pow(col,vec3(1.0/1.08)),1.0);}';

  function build(gl, buf) {
    var dv = new DataView(buf);
    if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'ESM1') throw new Error('format');
    var nt = dv.getUint32(4, true), P = new Int16Array(buf, 8, nt * 9), C = new Uint8Array(buf, 8 + nt * 18, nt * 3);
    var pos = new Float32Array(nt * 9), nor = new Float32Array(nt * 9), col = new Float32Array(nt * 9);
    var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], i, k, v;
    for (i = 0; i < nt * 9; i++) { v = P[i] / 1000; pos[i] = v; k = i % 3; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
    for (i = 0; i < nt; i++) {
      var o = i * 9, a = [pos[o], pos[o + 1], pos[o + 2]],
        u = [pos[o + 3] - a[0], pos[o + 4] - a[1], pos[o + 5] - a[2]], w = [pos[o + 6] - a[0], pos[o + 7] - a[1], pos[o + 8] - a[2]],
        nn = norm(cross(u, w)), r = C[i * 3] / 255, g = C[i * 3 + 1] / 255, b = C[i * 3 + 2] / 255;
      for (k = 0; k < 3; k++) { nor[o + k * 3] = nn[0]; nor[o + k * 3 + 1] = nn[1]; nor[o + k * 3 + 2] = nn[2]; col[o + k * 3] = r; col[o + k * 3 + 1] = g; col[o + k * 3 + 2] = b; }
    }
    function vb(d) { var bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return bb; }
    return { n: nt * 3, p: vb(pos), nr: vb(nor), c: vb(col), mn: mn, mx: mx };
  }
  function prog(gl) {
    function sh(t, s) { var x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; }
    var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p); return p;
  }

  function Viewer(host, url, hint) {
    var cv = document.createElement('canvas'); cv.className = 'v3d-canvas';
    cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', host.getAttribute('data-label') || '3D');
    var tip = document.createElement('span'); tip.className = 'v3d-hint'; tip.textContent = hint || '';
    host.appendChild(cv); host.appendChild(tip);
    var gl = cv.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) { tip.textContent = 'WebGL nicht verfügbar'; return; }
    var pr = prog(gl), M, yaw = -0.9, pitch = 0.42, dist = 1, tgt = [0, 0, 0], auto = true, vis = true, dirty = true;
    var loc = { p: gl.getAttribLocation(pr, 'p'), n: gl.getAttribLocation(pr, 'n'), c: gl.getAttribLocation(pr, 'c'), m: gl.getUniformLocation(pr, 'm'), e: gl.getUniformLocation(pr, 'e') };
    fetch(url).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
      M = build(gl, b);
      tgt = [(M.mn[0] + M.mx[0]) / 2, (M.mn[1] + M.mx[1]) / 2, (M.mx[2] - M.mn[2]) * 0.35];
      dist = Math.hypot(M.mx[0] - M.mn[0], M.mx[1] - M.mn[1], M.mx[2] - M.mn[2]) * 1.12;
      host.classList.add('v3d-ready'); dirty = true;
    }).catch(function () { tip.textContent = 'Modell konnte nicht geladen werden'; });
    function size() {
      var r = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(cv.clientWidth * r), h = Math.round(cv.clientHeight * r);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; dirty = true; }
    }
    function draw() {
      size(); if (!M) return;
      var cp = Math.cos(pitch), e = [tgt[0] + dist * cp * Math.cos(yaw), tgt[1] + dist * cp * Math.sin(yaw), tgt[2] + dist * Math.sin(pitch)];
      var m = mul(perspective(0.62, cv.width / cv.height, dist * 0.02, dist * 6), lookAt(e, tgt, [0, 0, 1]));
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.useProgram(pr);
      gl.uniformMatrix4fv(loc.m, false, new Float32Array(m)); gl.uniform3fv(loc.e, new Float32Array(e));
      [['p', M.p], ['n', M.nr], ['c', M.c]].forEach(function (a) { gl.bindBuffer(gl.ARRAY_BUFFER, a[1]); gl.enableVertexAttribArray(loc[a[0]]); gl.vertexAttribPointer(loc[a[0]], 3, gl.FLOAT, false, 0, 0); });
      gl.drawArrays(gl.TRIANGLES, 0, M.n);
    }
    var last = 0;
    function loop(t) {
      if (vis) {
        if (auto && M) { yaw += Math.min(t - last, 50) * 0.00018; dirty = true; }
        if (dirty) { draw(); dirty = false; }
      }
      last = t; requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { vis = en[0].isIntersecting; }).observe(cv);
    // Bedienung: Maus ziehen = drehen/kippen, Rad = zoomen; Touch: ein Finger waagrecht = drehen, zwei Finger = zoomen
    var pts = {}, pinch = 0;
    function stop() { if (auto) { auto = false; tip.classList.add('v3d-hide'); } }
    cv.addEventListener('pointerdown', function (ev) { pts[ev.pointerId] = [ev.clientX, ev.clientY, ev.pointerType]; cv.setPointerCapture(ev.pointerId); stop(); });
    cv.addEventListener('pointermove', function (ev) {
      var q = pts[ev.pointerId]; if (!q) return;
      var ids = Object.keys(pts);
      if (ids.length === 2) {
        var a = pts[ids[0]], b = pts[ids[1]]; q[0] = ev.clientX; q[1] = ev.clientY;
        var d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) { dist = Math.max(1, Math.min(80, dist * pinch / d)); dirty = true; } pinch = d; return;
      }
      var dx = ev.clientX - q[0], dy = ev.clientY - q[1]; q[0] = ev.clientX; q[1] = ev.clientY;
      yaw -= dx * 0.008; if (q[2] === 'mouse') pitch = Math.max(0.05, Math.min(1.45, pitch + dy * 0.006)); dirty = true;
    });
    function up(ev) { delete pts[ev.pointerId]; pinch = 0; }
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', function (ev) { ev.preventDefault(); stop(); dist = Math.max(1, Math.min(80, dist * Math.exp(ev.deltaY * 0.001))); dirty = true; }, { passive: false });
    window.addEventListener('resize', function () { dirty = true; });
  }

  document.addEventListener('click', function (ev) {
    var bt = ev.target.closest && ev.target.closest('.js-3d'); if (!bt) return;
    ev.preventDefault();
    var fig = document.getElementById(bt.getAttribute('data-target')); if (!fig) return;
    if (fig.querySelector('.v3d')) return;
    var host = document.createElement('div'); host.className = 'v3d';
    host.setAttribute('data-label', bt.getAttribute('data-label') || '');
    var img = fig.querySelector('img'); if (img) img.style.visibility = 'hidden';
    fig.appendChild(host); fig.classList.add('v3d-on');
    var cap = fig.querySelector('figcaption'); if (cap && bt.getAttribute('data-cap')) cap.textContent = bt.getAttribute('data-cap');
    bt.hidden = true;
    new Viewer(host, bt.getAttribute('data-model'), bt.getAttribute('data-hint'));
  });
})();
