/* Barra de menus estilo Windows (componente genérico).
 *
 * spec: [{ label: '&Arquivo', items: [ item | '-' ] }]
 * item: {
 *   label: 'Sal&var cenário…',        // & antes da letra de acesso (mnemônico)
 *   shortcut: 'Ctrl+S',               // atalho tratado pelo menu (executa a ação)
 *   hint: 'P',                        // atalho só exibido (tratado em outro lugar)
 *   action: () => {},
 *   checked: () => bool, radio: true, // marca ✓ (ou • se radio)
 *   disabled: () => bool,
 *   items: [...] | () => [...]        // submenu
 * }
 * Teclado: Alt ativa a barra · Alt+letra abre o menu · ↑↓←→ navegam · Enter executa · Esc fecha.
 */
(function () {
  'use strict';

  const KEYNAME = { 'Espaço': ' ', 'Esc': 'escape' };
  function parseShortcut(sc) {
    const parts = sc.split('+');
    const k = parts.pop();
    return { ctrl: parts.includes('Ctrl'), shift: parts.includes('Shift'), alt: parts.includes('Alt'), key: (KEYNAME[k] || k).toLowerCase() };
  }
  function eventKey(e) {
    if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase();
    return e.key.toLowerCase();
  }
  const matches = (e, m) => !!e.ctrlKey === m.ctrl && !!e.shiftKey === m.shift && !!e.altKey === m.alt && eventKey(e) === m.key;
  const isTyping = t => t && (t.tagName === 'INPUT' && t.type !== 'range' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

  function labelHtml(label) {
    const i = label.indexOf('&');
    if (i < 0) return { html: label, mn: null };
    const ch = label[i + 1];
    return { html: label.slice(0, i) + '<u>' + ch + '</u>' + label.slice(i + 2), mn: ch.toLowerCase() };
  }
  const val = (v, ...a) => (typeof v === 'function' ? v(...a) : v);

  class MenuBar {
    constructor(el, spec) {
      this.el = el; this.spec = spec;
      this.levels = [];          // dropdowns abertos: { el, items, rows, active }
      this.top = -1;             // menu de topo aberto
      this.kbFocus = -1;         // barra focada pelo teclado (sem dropdown)
      this.altDown = false; this.altUsed = false;
      this.shortcuts = [];
      this.buildBar();
      this.collectShortcuts(spec.flatMap(m => m.items));
      window.addEventListener('keydown', e => this.onKeyDown(e), true);
      window.addEventListener('keyup', e => this.onKeyUp(e), true);
      document.addEventListener('pointerdown', e => {
        if (!this.isOpen() && this.kbFocus < 0) return;
        if (this.el.contains(e.target) || this.levels.some(l => l.el.contains(e.target))) return;
        this.closeAll();
      }, true);
      window.addEventListener('blur', () => this.closeAll());
      window.addEventListener('resize', () => this.closeAll());
    }

    isOpen() { return this.top >= 0; }

    buildBar() {
      this.el.innerHTML = '';
      this.el.setAttribute('role', 'menubar');
      this.btns = this.spec.map((m, i) => {
        const { html, mn } = labelHtml(m.label);
        m._mn = mn;
        const b = document.createElement('button');
        b.className = 'mb-top'; b.innerHTML = html; b.type = 'button';
        b.setAttribute('role', 'menuitem'); b.setAttribute('aria-haspopup', 'true');
        b.addEventListener('pointerdown', e => { e.preventDefault(); this.top === i ? this.closeAll() : this.openTop(i, false); });
        b.addEventListener('pointerenter', () => { if (this.isOpen() && this.top !== i) this.openTop(i, false); });
        this.el.appendChild(b);
        return b;
      });
    }

    collectShortcuts(items) {
      (items || []).forEach(it => {
        if (it === '-' || !it) return;
        if (it.shortcut) this.shortcuts.push({ m: parseShortcut(it.shortcut), it });
        if (Array.isArray(it.items)) this.collectShortcuts(it.items);
      });
    }

    /* ---------------------------------------------------------- abrir / fechar */
    openTop(i, kb) {
      this.closeDrops();
      this.top = i; this.kbFocus = -1;
      this.btns.forEach((b, j) => b.classList.toggle('open', j === i));
      this.el.classList.add('active');
      const r = this.btns[i].getBoundingClientRect();
      this.openDrop(this.spec[i].items, r.left, r.bottom, null);
      if (kb) this.move(1, 0);
    }

    openDrop(items, x, y, parentRow) {
      items = val(items);
      const level = { el: document.createElement('div'), items, rows: [], active: -1 };
      const d = level.el;
      d.className = 'mb-drop'; d.setAttribute('role', 'menu');
      const depth = this.levels.length;
      items.forEach((it, idx) => {
        if (it === '-') { const s = document.createElement('div'); s.className = 'mb-sep'; d.appendChild(s); level.rows.push(null); return; }
        const { html, mn } = labelHtml(it.label);
        it._mn = mn;
        const dis = !!val(it.disabled), chk = it.checked ? !!val(it.checked) : false, sub = !!it.items;
        const row = document.createElement('div');
        row.className = 'mb-row' + (dis ? ' disabled' : '') + (sub ? ' has-sub' : '');
        row.setAttribute('role', it.checked ? (it.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem');
        if (it.checked) row.setAttribute('aria-checked', String(chk));
        row.innerHTML = `<span class="mb-chk">${chk ? (it.radio ? '•' : '✓') : ''}</span><span class="mb-lbl">${html}</span>` +
          `<span class="mb-sc">${it.shortcut || it.hint || ''}</span><span class="mb-arr">${sub ? '›' : ''}</span>`;
        row.addEventListener('pointerenter', () => {
          this.setActive(depth, idx);
          clearTimeout(this.subTimer);
          if (sub && !dis) this.subTimer = setTimeout(() => this.openSub(depth, idx, false), 220);
          else this.truncate(depth + 1);
        });
        row.addEventListener('click', e => { e.stopPropagation(); this.activate(depth, idx, false); });
        d.appendChild(row);
        level.rows.push(row);
      });
      document.body.appendChild(d);
      // posiciona (vira para dentro da janela se necessário)
      const W = window.innerWidth, H = window.innerHeight, w = d.offsetWidth, h = d.offsetHeight;
      let left = x, top = y;
      if (parentRow) {
        const pr = parentRow.getBoundingClientRect();
        left = pr.right - 2; top = pr.top - 5;
        if (left + w > W - 4) left = pr.left - w + 2;
      }
      left = Math.max(4, Math.min(left, W - w - 4));
      top = Math.max(4, Math.min(top, H - h - 4));
      d.style.left = left + 'px'; d.style.top = top + 'px';
      this.levels.push(level);
      return level;
    }

    openSub(depth, idx, kb) {
      const lv = this.levels[depth]; if (!lv) return;
      const it = lv.items[idx]; if (!it || !it.items || val(it.disabled)) return;
      if (this.levels[depth + 1] && this.levels[depth + 1].parentIdx === idx) { if (kb) this.move(1, depth + 1); return; }
      this.truncate(depth + 1);
      const nl = this.openDrop(it.items, 0, 0, lv.rows[idx]);
      nl.parentIdx = idx;
      lv.rows[idx].classList.add('sub-open');
      if (kb) this.move(1, depth + 1);
    }

    truncate(n) {
      while (this.levels.length > n) {
        const l = this.levels.pop(); l.el.remove();
        const p = this.levels[this.levels.length - 1];
        if (p) p.rows.forEach(r => r && r.classList.remove('sub-open'));
      }
    }
    closeDrops() { clearTimeout(this.subTimer); this.truncate(0); }
    closeAll() {
      this.closeDrops();
      this.top = -1; this.kbFocus = -1;
      this.btns.forEach(b => b.classList.remove('open', 'kb'));
      this.el.classList.remove('active', 'alt-mode');
    }

    setActive(depth, idx) {
      const lv = this.levels[depth]; if (!lv) return;
      lv.active = idx;
      lv.rows.forEach((r, j) => r && r.classList.toggle('active', j === idx));
    }

    /** Move o item ativo do nível (dir = +1/-1), pulando separadores e itens desabilitados. */
    move(dir, depth = this.levels.length - 1) {
      const lv = this.levels[depth]; if (!lv) return;
      const n = lv.items.length;
      let i = lv.active;
      for (let k = 0; k < n; k++) {
        i = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
        const it = lv.items[i];
        if (it !== '-' && !val(it.disabled)) { this.setActive(depth, i); return; }
        if (dir === 0) dir = 1;
      }
    }

    activate(depth, idx, kb) {
      const lv = this.levels[depth]; if (!lv) return;
      const it = lv.items[idx];
      if (!it || it === '-' || val(it.disabled)) return;
      if (it.items) { this.openSub(depth, idx, kb); return; }
      this.closeAll();
      try { it.action && it.action(); } catch (err) { console.error(err); }
    }

    /* ---------------------------------------------------------------- teclado */
    onKeyDown(e) {
      if (e.key === 'Alt') { this.altDown = true; this.altUsed = false; return; }
      if (this.altDown) this.altUsed = true;

      // Alt+letra: abre o menu correspondente
      if (e.altKey && !e.ctrlKey && /^Key[A-Z]$/.test(e.code)) {
        const ch = e.code.slice(3).toLowerCase();
        const i = this.spec.findIndex(m => m._mn === ch);
        if (i >= 0) { e.preventDefault(); e.stopImmediatePropagation(); this.openTop(i, true); return; }
      }

      if (this.isOpen()) { this.navKey(e); return; }
      if (this.kbFocus >= 0) { this.barKey(e); return; }

      // atalhos globais
      if (isTyping(e.target)) return;
      for (const { m, it } of this.shortcuts) {
        if (matches(e, m)) {
          if (m.key === ' ' && e.target && e.target.tagName === 'BUTTON') return;
          e.preventDefault(); e.stopImmediatePropagation();
          if (!val(it.disabled)) { try { it.action && it.action(); } catch (err) { console.error(err); } }
          return;
        }
      }
    }

    onKeyUp(e) {
      if (e.key !== 'Alt') return;
      const lone = this.altDown && !this.altUsed;
      this.altDown = false;
      if (!lone) return;
      e.preventDefault();
      if (this.isOpen() || this.kbFocus >= 0) { this.closeAll(); return; }
      this.kbFocus = 0;                                  // Alt sozinho: foca a barra (estilo Windows)
      this.el.classList.add('active', 'alt-mode');
      this.btns.forEach((b, j) => b.classList.toggle('kb', j === 0));
    }

    barKey(e) {
      const n = this.spec.length, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        stop(); this.kbFocus = (this.kbFocus + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
        this.btns.forEach((b, j) => b.classList.toggle('kb', j === this.kbFocus));
      } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') { stop(); this.openTop(this.kbFocus, true); this.el.classList.add('alt-mode'); }
      else if (e.key === 'Escape') { stop(); this.closeAll(); }
      else if (/^Key[A-Z]$/.test(e.code)) {
        const i = this.spec.findIndex(m => m._mn === e.code.slice(3).toLowerCase());
        stop(); if (i >= 0) { this.openTop(i, true); this.el.classList.add('alt-mode'); }
      }
    }

    navKey(e) {
      const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
      const depth = this.levels.length - 1, lv = this.levels[depth];
      const n = this.spec.length;
      switch (e.key) {
        case 'ArrowDown': stop(); this.move(1); break;
        case 'ArrowUp': stop(); this.move(-1); break;
        case 'ArrowRight': {
          stop();
          const it = lv && lv.items[lv.active];
          if (it && it !== '-' && it.items && !val(it.disabled)) this.openSub(depth, lv.active, true);
          else this.openTop((this.top + 1) % n, true);
          break;
        }
        case 'ArrowLeft':
          stop();
          if (depth > 0) this.truncate(depth);
          else this.openTop((this.top - 1 + n) % n, true);
          break;
        case 'Enter': case ' ':
          stop(); if (lv && lv.active >= 0) this.activate(depth, lv.active, true); break;
        case 'Escape':
          stop();
          if (depth > 0) this.truncate(depth);
          else { const t = this.top; this.closeAll(); this.kbFocus = t; this.el.classList.add('active'); this.btns[t].classList.add('kb'); }
          break;
        case 'Tab': stop(); break;
        default:
          if (/^Key[A-Z]$/.test(e.code) && !e.ctrlKey) {
            stop();
            const ch = e.code.slice(3).toLowerCase();
            const idx = lv ? lv.items.findIndex(it => it !== '-' && it._mn === ch && !val(it.disabled)) : -1;
            if (idx >= 0) { this.setActive(depth, idx); this.activate(depth, idx, true); }
          } else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) stop();
      }
    }
  }

  window.MenuBar = MenuBar;
})();
