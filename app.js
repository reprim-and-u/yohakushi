(() => {
  const $ = id => document.getElementById(id);
  const editor = $('editor');
  const BLANK = '\u2800';   // 特殊空白（点字の空白）
  const WIDE = '\u3000';    // 全角空白

  // Xの数え方：全角は1、半角と改行は0.5、絵文字は1、URLは11.5（上限140）
  function xLength(text) {
    let urls = 0;
    const rest = text.normalize('NFC').replace(/https?:\/\/[!-~]+/g, () => (urls++, ''));
    const parts = window.Intl && Intl.Segmenter
      ? Array.from(new Intl.Segmenter().segment(rest), p => p.segment)
      : Array.from(rest);
    let weight = urls * 23;
    for (const part of parts) {
      if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(part)) {
        weight += 2;
        continue;
      }
      for (const ch of part) {
        const c = ch.codePointAt(0);
        const half = c <= 4351 || (c >= 8192 && c <= 8205) ||
          (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247);
        weight += half ? 1 : 2;
      }
    }
    return weight / 2;
  }

  // 「X残り」と「余白詩モード」（前回の状態を覚えておく）
  const load = key => { try { return localStorage.getItem(key) === '1'; } catch { return false; } };
  const store = (key, on) => { try { localStorage.setItem(key, on ? '1' : '0'); } catch {} };
  let xMode = load('xmode');
  let poemMode = load('poem');

  // 余白詩モードの見た目を反映
  function applyMode() {
    document.body.classList.toggle('poem', poemMode);
    editor.wrap = poemMode ? 'off' : 'soft';
    $('poem').setAttribute('aria-checked', poemMode);
    editor.scrollLeft = 0;
  }

  function update() {
    const showX = xMode && !poemMode;
    const left = Math.floor(140 - xLength(editor.value));
    $('xmode').setAttribute('aria-checked', xMode);
    $('count').textContent = showX ? `残り ${left}` : `${[...editor.value].length}字`;
    $('count').classList.toggle('over', showX && left < 0);
  }

  // ふわっと消して、切り替えて、ふわっと戻す
  function crossfade(elements, change) {
    elements.forEach(el => el.classList.add('fading'));
    setTimeout(() => {
      change();
      elements.forEach(el => el.classList.remove('fading'));
    }, 250);
  }

  $('xmode').onclick = () => {
    xMode = !xMode;
    store('xmode', xMode);
    crossfade([$('xmode'), $('count')], update);
  };

  $('poem').onclick = () => {
    poemMode = !poemMode;
    store('poem', poemMode);
    crossfade([$('poem'), $('count'), editor], () => { applyMode(); update(); });
  };

  // 選択範囲を置き換える（「元に戻す」が効く方法を優先）
  function replace(text, start = editor.selectionStart, end = editor.selectionEnd) {
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(start, end);
    const ok = text
      ? document.execCommand('insertText', false, text)
      : start === end || document.execCommand('delete');
    if (!ok) editor.setRangeText(text, start, end, 'end');
    update();
  }

  // 改行。行頭の空白は次の行にも引き継ぐ
  function newline() {
    const before = editor.value.slice(0, editor.selectionStart);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    const indent = line.match(/^[\u2800\u3000 ]*/)[0];
    replace('\n' + indent);
  }

  // カーソルのある行（改行から改行まで）の範囲
  function currentLine() {
    const value = editor.value;
    const start = value.slice(0, editor.selectionStart).lastIndexOf('\n') + 1;
    let end = value.indexOf('\n', editor.selectionEnd);
    if (end < 0) end = value.length;
    return { start, end, text: value.slice(start, end) };
  }

  $('blank').onclick = () => replace(BLANK);
  $('wide').onclick = () => replace(WIDE);
  $('newline').onclick = newline;

  $('duplicate').onclick = () => {
    const { end, text } = currentLine();
    replace('\n' + text, end, end);
  };

  // 行の中の空白だけを消す（文字と改行は残す）
  $('clear').onclick = () => {
    const { start, end, text } = currentLine();
    const cleared = text.replace(/[^\S\n]|\u2800/g, '');
    if (cleared === text) return;
    if (cleared) return replace(cleared, start, end);
    // 空白だけの行は直接書き換える。
    // execCommandの削除だと、スマホでは改行まで一緒に消えることがある
    editor.focus({ preventScroll: true });
    editor.setRangeText('', start, end, 'end');
    editor.setSelectionRange(start, start);
    update();
  };

  $('remove').onclick = () => {
    let { start, end } = currentLine();
    if (end < editor.value.length) end++;
    else if (start > 0) start--;
    replace('', start, end);
  };

  // ボタンを押してもキーボードが閉じないようにする
  document.querySelector('.tools').addEventListener('mousedown', e => e.preventDefault());

  editor.addEventListener('keydown', e => {
    // 日本語変換を確定するEnterは邪魔しない
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    newline();
  });

  // コピーボタン：ふわっと消えて、表示を変えて、ふわっと現れる
  const copyButton = $('copy');
  let timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));

  function fadeTo(label, done) {
    copyButton.classList.add('fading');
    later(() => {
      copyButton.textContent = label;
      copyButton.classList.toggle('done', done);
      copyButton.classList.remove('fading');
    }, 350);
  }

  copyButton.onclick = async () => {
    let ok = true;
    try {
      await navigator.clipboard.writeText(editor.value);
    } catch {
      editor.select();
      ok = document.execCommand('copy');
    }
    timers.forEach(clearTimeout);
    timers = [];
    fadeTo(ok ? 'コピー済み' : 'コピー失敗', ok);
    later(() => fadeTo('コピー', false), 2200);
  };

  // ボタンを押してもキーボードが閉じないようにする
  document.querySelector('.meter').addEventListener('mousedown', e => e.preventDefault());

  editor.addEventListener('input', update);
  // ───── 画像の書き出し ─────
  const sheet = $('sheet');
  const SIZES = { '1:1': [2160, 2160], '4:5': [2160, 2700], '9:16': [1440, 2560], '16:9': [2560, 1440] };
  const picked = name => document.querySelector(`input[name="${name}"]:checked`).value;
  let file = null;       // 保存する画像
  let previewUrl = '';
  let latest = 0;        // 古い描画結果を捨てるための番号

  // 装飾：右上に黒丸、左下に白丸を縦3つと、一番下の丸から右へ横線（文字色で描く）
  function decorate(ctx, w, h) {
    const s = Math.min(w, h);
    const m = s * .109;          // 端から装飾の中心まで
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle;

    ctx.beginPath();
    ctx.arc(w - m, m, s * .0088, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineWidth = s * .0023;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(m, h - m - s * .04 * i, s * .0069, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(m + s * .05, h - m);
    ctx.lineTo(m + s * .263, h - m);
    ctx.stroke();
    ctx.restore();

    // 文字を重ねない範囲（左, 上, 右, 下）
    return [
      [w - m - s * .025, m - s * .025, w - m + s * .025, m + s * .025],
      [m - s * .02, h - m - s * .1, m + s * .02, h - m + s * .02],
      [m, h - m - s * .02, m + s * .28, h - m + s * .02]
    ];
  }

  function draw() {
    const [w, h] = SIZES[picked('ratio')];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = $('bg').value;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = $('fg').value;
    const keepOut = decorate(ctx, w, h);

    // 行末の空白と、前後の空行は位置の計算に入れない
    const lines = editor.value.split('\n').map(line => line.replace(/[\s\u2800]+$/, ''));
    while (lines.length && !lines[0]) lines.shift();
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (!lines.length) return canvas;

    const family = getComputedStyle(editor).fontFamily;
    ctx.font = `100px ${family}`;
    const filled = lines.filter(Boolean);
    const left = Math.min(...filled.map(l => ctx.measureText(l.match(/^[\s\u2800]*/)[0]).width));
    const right = Math.max(...filled.map(l => ctx.measureText(l).width));
    const LEADING = 2;
    const height = ((lines.length - 1) * LEADING + 1) * 100;

    // 基本の文字サイズ。はみ出すときは全体が収まるまで縮める
    const s = Math.min(w, h);
    let size = Math.min(s * .032, (w - s * .24) / (right - left) * 100, (h - s * .24) / height * 100);
    let placed;
    for (let tries = 0; tries < 40; tries++, size *= .96) {
      const scale = size / 100;
      const x = (w - (right - left) * scale) / 2 - left * scale;
      const y = (h - height * scale) / 2 + size / 2;
      placed = lines.map((line, i) => ({ line, x, y: y + i * size * LEADING }));
      // 装飾に重なる行があれば、少し小さくしてやり直す
      const hit = placed.some(({ line, y }) => {
        if (!line) return false;
        const from = x + ctx.measureText(line.match(/^[\s\u2800]*/)[0]).width * scale;
        const to = x + ctx.measureText(line).width * scale;
        return keepOut.some(([l, t, r, b]) => from < r && to > l && y - size / 2 < b && y + size / 2 > t);
      });
      if (!hit) break;
    }
    ctx.font = `${size}px ${family}`;
    ctx.textBaseline = 'middle';
    placed.forEach(({ line, x, y }) => ctx.fillText(line, x, y));
    return canvas;
  }

  function render() {
    const id = ++latest;
    file = null;
    $('save').disabled = true;
    draw().toBlob(blob => {
      if (id !== latest || !blob) return;
      URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(blob);
      $('preview').src = previewUrl;
      file = new File([blob], `yohakushi-${Date.now()}.png`, { type: 'image/png' });
      $('save').disabled = !editor.value.replace(/[\s\u2800]/g, '');
    }, 'image/png');
  }

  $('image').onclick = () => {
    editor.blur();
    render();
    sheet.showModal();
  };
  $('close').onclick = () => sheet.close();
  sheet.addEventListener('click', e => { if (e.target === sheet) {
    const r = sheet.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheet.close();
  } });
  sheet.addEventListener('input', render);

  $('save').onclick = async () => {
    if (!file) return;
    // スマホは共有メニュー（「画像を保存」が選べる）、PCはダウンロード
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = file.name;
    link.click();
  };

  applyMode();
  update();
})();
