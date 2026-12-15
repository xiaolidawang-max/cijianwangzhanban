/* Shared desktop navigation. The reader, review queue and search keep their own cursors. */
(() => {
  'use strict';
  const S = window.CijianStore;
  const wide = matchMedia('(min-width: 961px)');
  const modes = [
    ['card', '精读', 'book'], ['illustrated', '图解', 'image'],
    ['listen', '听读', 'headphones', '换词时自动朗读'], ['typing', '拼写', 'keyboard', '跟打或听写'],
    ['cloze', '填空', 'cloze', '补全例句或搭配'], ['quiz', '测试', 'test', '选词、辨义或辨音']
  ];
  const review = [['due', '今日到期', 'spark'], ['hard', '生词本', 'bookmark'], ['leech', '顽固错词', 'flame']];
  const lists = [['all', '全部单词', 'list'], ...review.slice(1),
    ['fav', '我的收藏', 'star'], ['note', '我的笔记', 'edit'], ['custom', '自编释义', 'book']];

  function create({ h, icon, makeSidebarToggle, themeBtn, sfxBtn, view }) {
    const nav = document.querySelector('.sidebar');
    const tools = nav.querySelector('.side-top-acts');
    const tree = h('nav', { class: 'desk-tree', 'aria-label': '章节和词单' });
    const tabs = h('nav', { class: 'sources', 'aria-label': '学习内容' },
      [['章节', '#/study'], ['复习', '#/study?deck=due'], ['词单', '#/lookup?scope=all&q=']].map(
        ([name, href]) => h('a', { href }, name)));
    const mine = h('a', { class: 'mine', href: '#/mine' }, icon('chart'), '我的数据');
    const prefs = h('a', { class: 'prefs', href: '#/mine?settings=1', title: '学习偏好', 'aria-label': '学习偏好',
      onclick: e => {
        if (location.hash === '#/mine?settings=1') {
          e.preventDefault();
          showSettings();
        }
      } }, icon('gear'));
    const foot = h('div', { class: 'desk-foot' }, mine, prefs);
    const toggle = makeSidebarToggle();
    toggle.classList.add('desk-only');
    nav.querySelector('.side-search-wrap').after(tabs, tree, foot);
    let section = '', expanded = '', lastChapter, lastWord, lastMask;
    let reader = null;
    function layout() {
      if (wide.matches) {
        tools.append(toggle);
        prefs.before(themeBtn, sfxBtn);
      } else {
        tools.append(sfxBtn, themeBtn);
        toggle.remove();
      }
    }
    layout();
    wide.addEventListener('change', () => { layout(); sync(); });

    function showSettings() {
      const settings = document.getElementById('ck-settings');
      if (!settings) return;
      settings.open = true;
      settings.querySelector('summary').focus({ preventScroll: true });
      settings.scrollIntoView({ block: 'start' });
    }

    function reveal(row, wrap, center) {
      if (!row || !wrap) return;
      const y = row.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
      if (center || y < 0 || y + row.offsetHeight > wrap.clientHeight)
        wrap.scrollTop += y - (wrap.clientHeight - row.offsetHeight) / 2;
    }

    function showWords(id, scroll = true) {
      const old = tree.querySelector('.openchapter');
      old?.previousElementSibling.setAttribute('aria-expanded', 'false');
      old?.remove();
      expanded = id;
      if (!id) return;
      const label = tree.querySelectorAll('.ch-label')[S.chapterNo.get(id) - 1];
      if (!label) return;
      const panel = h('div', { class: 'ch-words' }, S.byChapter.get(id).map((word, i) =>
        h('a', { class: 'entry', href: '#/study?w=' + encodeURIComponent(word.id), 'data-word': word.id, title: word.word,
          onclick: e => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
            if (reader?.select(word, i)) e.preventDefault();
          } }, h('span', null, String(i + 1).padStart(3, '0')), h('b', { lang: 'en' }, word.word))));
      label.setAttribute('aria-expanded', 'true');
      label.after(h('div', { class: 'openchapter' }, panel));
      highlight(reader?.current(), true);
      if (scroll) {
        const y = label.getBoundingClientRect().top - tree.getBoundingClientRect().top;
        if (y < 0 || y + label.offsetHeight + panel.offsetHeight > tree.clientHeight) tree.scrollTop += y;
      }
    }
    function highlight(w, center) {
      const panel = tree.querySelector('.ch-words');
      if (!panel) return;
      panel.querySelector('[aria-current]')?.removeAttribute('aria-current');
      if (!w || w.chapter !== expanded) return;
      const row = panel.children[S.byChapter.get(expanded).indexOf(w)];
      row?.setAttribute('aria-current', 'true');
      reveal(row, panel, center);
    }
    function chapters(kind) {
      return S.chapters.map((c, i) => {
        const label = [
          icon('right'), h('span', null, String(i + 1).padStart(2, '0')),
          h('strong', null, c.name), h('small', null, String(S.byChapter.get(c.id).length))
        ];
        if (kind === 'chapters') return h('button', {
          class: 'ch-label', type: 'button', 'aria-expanded': 'false',
          onclick: () => showWords(expanded === c.id ? '' : c.id)
        }, label);
        return h('a', { class: 'ch-label', href: (kind === 'list' ? '#/lookup?q=&c=' : '#/study?c=') + encodeURIComponent(c.id) }, label);
      });
    }

    const sub = (title, hint) => h('div', { class: 'subcat' }, title, h('span', null, hint));
    function refreshNotes() {
      if (section !== 'list') return;
      tree.querySelector('[data-key=note] em').textContent = S.words.filter(w => S.noteOf(w).trim()).length.toLocaleString();
      tree.querySelector('[data-key=custom] em').textContent = S.customMeaningIds().size.toLocaleString();
    }
    function sources(kind) {
      const isReview = kind === 'review';
      const group = h('div', { class: 'smart' }, (isReview ? review : lists).map(([key, name, glyph]) => {
        const href = isReview ? '#/study?deck=' + key : '#/lookup?q=&scope=' + key;
        return h('a', { class: 'item', href, 'data-key': key }, icon(glyph), name, h('em'));
      }));
      tree.append(group);
      if (isReview) {
        tree.append(sub('复习安排', '未来 7 天'));
        for (let i = 0; i < 7; i++) tree.append(h('div', { class: 'sched' }));
      } else {
        tree.append(sub('按章节浏览', S.chapters.length + ' 章'), ...chapters(kind));
        // Recount on entry and edits, not on each search keystroke.
        refreshNotes();
      }
    }
    function sync() {
      if (!wide.matches || !S.chapters?.length || !view.dataset.route) return;
      const { route } = view.dataset;
      const deck = reader?.deck() || '';
      const isList = route === 'lookup';
      const kind = route === 'mine' ? 'data' : isList || ['fav', 'note', 'custom', 'selection'].includes(deck) ? 'list' : deck ? 'review' : 'chapters';
      const next = isList ? view.dataset.scope : deck === 'selection' ? reader.selection() : deck;
      const w = reader?.current();
      const masked = reader?.mask();
      if (kind !== section) {
        section = kind;
        lastChapter = lastWord = lastMask = null;
        tree.replaceChildren();
        tree.scrollTop = 0;
        expanded = '';
        if (kind === 'chapters') tree.append(...chapters(kind));
        else if (kind === 'data') tree.append(sub('章节目录', S.chapters.length + ' 章'), ...chapters(kind));
        else sources(kind);
        tree.dataset.kind = kind;
        const idx = kind === 'review' ? 1 : kind === 'list' ? 2 : 0;
        Array.from(tabs.children).forEach((el, i) => el.classList.toggle('chosen', i === idx));
        if (kind === 'data') mine.setAttribute('aria-current', 'page'); else mine.removeAttribute('aria-current');
      }
      if (kind === 'chapters') {
        tree.classList.toggle('masked', Boolean(masked));
        if (w?.chapter !== lastChapter || masked !== lastMask) {
          lastChapter = w?.chapter;
          lastMask = masked;
          if (masked || lastChapter !== expanded) showWords(masked ? '' : lastChapter);
          else highlight(w, false);
        } else if (lastWord !== w?.id) highlight(w, false);
        lastWord = w?.id;
      } else if (kind !== 'data') {
        const counts = { due: S.dueWords().length, hard: S.hardWords().length, leech: S.leechWords().length,
          all: S.words.length, fav: S.favSet().size };
        for (const el of tree.querySelectorAll('.item')) {
          el.classList.toggle('cur', next === el.dataset.key);
          const count = counts[el.dataset.key];
          if (count != null) el.querySelector('em').textContent = count.toLocaleString();
        }
        if (kind === 'review') {
          const rows = tree.querySelectorAll('.sched');
          S.forecastDays(8).slice(1).forEach(({ dateKey, count }, i) => {
            const date = new Date(dateKey + 'T12:00:00');
            rows[i].replaceChildren(h('span', null, '周' + '日一二三四五六'[date.getDay()]),
              h('small', null, dateKey.slice(5).replace('-', ' / ')), h('b', null, count + ' 词'));
          });
        } else {
          tree.querySelectorAll('.ch-label').forEach((el, i) =>
            el.classList.toggle('cur', next === 'chapter' && view.dataset.chapter === S.chapters[i].id));
        }
      }
    }
    function picker(onPick, chapterReader = false) {
      return h('div', { class: 'reading-modes', role: 'group', 'aria-label': '学习模式' },
        modes.filter(([id]) => chapterReader || id !== 'illustrated').map(([id, name, glyph]) => h('button', {
          type: 'button', 'data-kind': id, 'aria-pressed': 'false', onclick: () => onPick(id)
        }, icon(glyph), name)));
    }
    return { wide, modes, sync, picker, showSettings,
      chapterLink(href) { tabs.firstElementChild.setAttribute('href', href); },
      setReader(value) { reader = value; if (!reader) section = ''; },
      refreshNotes
    };
  }
  window.CijianDesktop = { create };
})();
