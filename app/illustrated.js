/* Picture groups are a reading mode. All official entries, audio and bookmarks
   belong to CijianStore. Extra comparison cards never enter the review queue. */
(() => {
  'use strict';
  const data = window.CijianIllustratedData;
  const S = window.CijianStore;
  const groups = data?.groups || [];
  const byWord = new Map();
  groups.forEach((g, i) => g.cards.forEach(c => { if (c.id) byWord.set(c.id, i); }));
  const pad = i => String(i + 1).padStart(2, '0');
  const source = c => './illustrations/geography/' + c.art + '.webp';
  const web = location.protocol !== 'file:';
  const sheet = i => './illustrations/cards/' + pad(i) + '.webp?v=47';
  const word = c => c?.id && S.byId.get(c.id);
  const lightConnection = () => navigator.connection?.saveData ||
    /(^|-)2g$/.test(navigator.connection?.effectiveType || '');
  const recent = new Map();
  function warm(url, priority = 'low') {
    if (!web || !url || recent.has(url) || (priority === 'low' && lightConnection())) return;
    const img = new Image();
    img.decoding = 'async';
    img.fetchPriority = priority;
    img.onerror = () => recent.delete(url);
    img.src = url;
    recent.set(url, img);
    if (recent.size > 5) recent.delete(recent.keys().next().value);
  }
  function warmGroup(w, priority) {
    const i = byWord.get(w?.id);
    if (i !== undefined) warm(sheet(i), priority);
  }
  function preview(element, offset, type, rows) {
    if (!web || offset < 0) return;
    element.classList.add('has-preview');
    element.style.setProperty('--preview-src', 'url("./illustrations/' + type + '-preview.webp?v=47")');
    element.style.setProperty('--preview-pos', ((offset % 16) * 100 / 15) + '% ' + (Math.floor(offset / 16) * 100 / (rows - 1)) + '%');
    element.style.setProperty('--preview-size', '1600% ' + rows * 100 + '%');
  }
  function previewStudy(element, w) {
    if (web && w.chapter === data?.chapter) {
      preview(element, S.byChapter.get(w.chapter).indexOf(w), 'study', 15);
    }
  }
  // At this point the user may still be waiting for the dictionary. Start the right
  // group from the deep link or saved position before the first card mounts.
  if (web && (!location.hash || location.hash.startsWith('#/study'))) {
    const params = new URLSearchParams(location.hash.split('?')[1] || '');
    const saved = S?.ls.get(S.POS_KEY, null);
    const id = params.get('w') || (params.has('c') ? null : saved?.id);
    const i = byWord.get(id) ?? ((!id && (!params.has('c') || params.get('c') === data?.chapter)) ? 0 : -1);
    if (i >= 0 && !params.has('deck') && [null, 'illustrated', 'card'].includes(params.get('mode'))) {
      const direct = params.get('mode') === 'illustrated';
      warm(sheet(i), direct ? 'high' : 'low');
      warm('./illustrations/picture-preview.webp?v=47');
    }
  }
  const hasChapter = chapter => chapter === data?.chapter && byWord.size > 0;

  function create({ stage, h, icon, favButton, wordWidthEm, playWord, toast, swipe,
    openLightbox, openDetail, select, note, switchMode }) {
    let group = -1, active, guessing = false, unbind, picker, root, playlist, rowObserver;
    const wide = matchMedia('(min-width:961px)');
    let run = 0, playing = null, playingGroup = false, aheadTimer;
    function prepareNext(index, direction) {
      clearTimeout(aheadTimer);
      if (!web || lightConnection() || document.hidden) return;
      aheadTimer = setTimeout(() => {
        if (group !== index || !root?.isConnected) return;
        const next = group + (direction === 'prev' ? -1 : 1);
        if (groups[next]) warm(sheet(next));
        const entry = word(active);
        if (entry?.imageUrl) warm(S.mediaUrl(entry.imageUrl));
      }, 100);
    }
    const nodes = new Map();
    const revealed = new Set();
    const masked = c => guessing && !revealed.has(c);
    const button = (cls, label, action, ...kids) => h('button', {
      class: 'pic-' + cls, type: 'button', 'aria-label': label, title: label, onclick: action
    }, kids);
    const action = (cls, label, fn, ...kids) => {
      const b = button(cls, label, fn, kids);
      b.dataset.sfx = 'none';
      return b;
    };

    function focusCard(c, passive = false) {
      if (!c || !nodes.has(c)) return;
      active = c;
      for (const [item, node] of nodes) node.classList.toggle('is-current', item === c);
      select(word(c), passive);
    }
    // Phones show a vertical stack. Follow the card being read once scrolling settles.
    // Wide rows, the directory and group playback keep their explicit selection.
    let settleTimer, rowTimer;
    const singleColumn = () => stage.clientWidth < 507 && matchMedia('(max-width: 960px)').matches;
    function readingBounds() {
      const top = Math.max(0, document.querySelector('.study-top')?.getBoundingClientRect().bottom || 0);
      const pager = root?.querySelector('.pic-pager')?.getBoundingClientRect();
      const tabs = document.querySelector('.mobile-tabbar')?.getBoundingClientRect();
      const bottom = Math.min(innerHeight, tabs?.height ? tabs.top : innerHeight, pager?.top > top ? pager.top : innerHeight);
      return { top: top + 7, bottom: bottom - 7 };
    }
    function followVisible() {
      clearTimeout(settleTimer);
      if (wide.matches) { followRow(); return; }
      if (!singleColumn() || !root?.isConnected || playingGroup || playing || document.hidden ||
          document.querySelector('dialog[open]')) return;
      const { top, bottom } = readingBounds();
      if (bottom <= top) return;
      for (const [c, node] of nodes) {
        const rect = node.getBoundingClientRect();
        const visible = Math.min(bottom, rect.bottom) - Math.max(top, rect.top);
        if (visible < Math.min(rect.height, bottom - top) * .58) continue;
        if (active !== c) focusCard(c, true);
        break;
      }
    }
    function onScroll() {
      clearTimeout(settleTimer);
      if (singleColumn() && !playingGroup) settleTimer = setTimeout(followVisible, 145);
    }
    // Large groups can fill a second row on laptops. Keep the page controls stationary.
    function syncRows() {
      if (!root?.isConnected) return;
      const grid = root.querySelector('.pic-grid');
      const jump = root.querySelector('.pic-row-jump');
      if (!jump) return;
      jump.hidden = !wide.matches || grid.scrollHeight <= grid.clientHeight + 8;
      if (jump.hidden) return;
      const up = grid.scrollTop > (grid.scrollHeight - grid.clientHeight) / 2;
      const items = [...grid.children];
      const first = items.filter(el => el.offsetTop === items[0].offsetTop).length;
      const label = (up ? '上排 ' : '下排 ') + (up ? first : items.length - first) + ' 张';
      if (jump.title === label) return;
      jump.title = label;
      jump.setAttribute('aria-label', '查看' + label + '词卡');
      jump.toggleAttribute('data-up', up);
      jump.replaceChildren(label, icon('down', 'sm'));
    }
    function followRow() {
      clearTimeout(rowTimer);
      if (!wide.matches || !root?.isConnected || playingGroup || playing || document.hidden ||
          document.querySelector('dialog[open]')) return;
      const grid = root.querySelector('.pic-grid');
      if (grid.scrollHeight <= grid.clientHeight + 8) return;
      const start = grid.firstElementChild.offsetTop + grid.scrollTop;
      const visible = node => node && Math.abs(node.offsetTop - start) < grid.clientHeight / 2;
      if (visible(nodes.get(active))) return;
      const row = [...nodes].find(([c, node]) => visible(node) && word(c));
      if (row) focusCard(row[0], true);
    }
    function onRowScroll() {
      syncRows();
      clearTimeout(rowTimer);
      if (wide.matches && !playingGroup) rowTimer = setTimeout(followRow, 130);
    }
    function moveRow(up) {
      stop();
      const grid = root.querySelector('.pic-grid');
      const first = grid.firstElementChild;
      const next = up ? first : [...grid.children].find(n => n.offsetTop > first.offsetTop);
      if (!next) return;
      grid.scrollTop = up ? 0 : grid.scrollHeight;
      const item = [...nodes].find(([, n]) => n === next);
      if (item) focusCard(item[0], true);
      syncRows();
    }
    function keepVisible(c) {
      const node = nodes.get(c);
      if (!node || !node.isConnected) return;
      const grid = node.parentElement;
      if (wide.matches && grid.scrollHeight > grid.clientHeight + 8) {
        grid.scrollTop = node.offsetTop - grid.firstElementChild.offsetTop;
        syncRows();
        if (grid.getBoundingClientRect().bottom <= innerHeight + 1) return;
      }
      const box = node.getBoundingClientRect();
      const { top, bottom } = readingBounds();
      if (box.top >= top - 2 && box.bottom <= bottom + 2) return;
      if (singleColumn() && bottom > top) {
        const offset = (box.top + box.bottom - top - bottom) / 2;
        if (Math.abs(offset) > 2) window.scrollBy({ top: offset, behavior: 'instant' });
      } else {
        node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }
    function syncPlayback() {
      if (playlist) {
        playlist.setAttribute('aria-pressed', String(playingGroup));
        playlist.replaceChildren(icon(playingGroup ? 'stop' : 'play', 'sm'), playingGroup ? '停止' : '听这组');
        playlist.title = playlist.ariaLabel = playingGroup ? '停止播放' : '用词间发音依次朗读本组单词';
      }
      const control = root?.querySelector('.pic-stop-group');
      if (control) {
        control.hidden = !playingGroup;
        root.querySelector('.pic-progress').hidden = playingGroup;
        if (playingGroup) {
          const batch = groups[group].cards.filter(word);
          const number = Math.max(1, batch.indexOf(playing || active) + 1);
          control.replaceChildren(icon('stop', 'sm'), '停止 ' + number + '/' + batch.length);
          control.setAttribute('aria-label', '停止本组播放，当前第 ' + number + ' 个，共 ' + batch.length + ' 个');
        }
      }
      for (const [c, node] of nodes) {
        const on = c === playing;
        node.classList.toggle('is-playing', on);
        for (const b of node.querySelectorAll('.pic-sound')) {
          b.setAttribute('aria-pressed', String(on));
          b.title = b.ariaLabel = on ? '停止播放' : masked(c) ? '听发音' : '播放 ' + c.w + ' 的发音';
          b.replaceChildren(icon(on ? 'stop' : 'speaker', 'sm'));
        }
      }
    }
    function stop() {
      run++;
      if (playing || playingGroup) S.stopAudio();
      playing = null;
      playingGroup = false;
      syncPlayback();
    }
    async function listen(c) {
      const toggle = c ? playing === c : playingGroup;
      stop();
      if (toggle) return;
      const batch = c ? [c] : groups[group].cards.filter(word);
      const token = run;
      playingGroup = !c;
      for (const item of batch) {
        if (token !== run || !word(item)) return;
        playing = item;
        focusCard(item);
        if (!c) keepVisible(item);
        syncPlayback();
        const ok = await playWord(word(item), false);
        if (token !== run) return;
        if (!ok) { toast('发音暂时无法播放，请再试一次'); break; }
        if (!c && item !== batch.at(-1)) {
          playing = null;
          syncPlayback();
          await new Promise(resolve => setTimeout(resolve, 380));
        }
      }
      if (token === run) stop();
    }

    function flip(c, back) {
      if (masked(c)) return reveal(c);
      const node = nodes.get(c);
      const front = node.querySelector('.pic-front');
      const reverse = node.querySelector('.pic-back');
      const showing = back ?? !node.classList.contains('is-back');
      const hadFocus = node.contains(document.activeElement);
      focusCard(c);
      node.classList.toggle('is-back', showing);
      front.inert = showing;
      reverse.inert = !showing;
      reverse.scrollTop = 0;
      reverse.querySelector('.pic-usage').scrollTop = 0;
      if (showing && singleColumn()) keepVisible(c);
      if (hadFocus) node.querySelector(showing ? '.pic-back' : '.pic-art').focus({ preventScroll: true });
      S.sfx('flip');
    }
    function reveal(c) {
      revealed.add(c);
      const old = nodes.get(c);
      const hadFocus = old.contains(document.activeElement);
      const node = card(c);
      old.replaceWith(node);
      focusCard(c);
      if (singleColumn()) keepVisible(c);
      syncPlayback();
      if (hadFocus) node.querySelector('.pic-art').focus({ preventScroll: true });
      S.sfx('flip');
    }

    function head(c) {
      const label = word(c)
        ? action('name', '播放 ' + c.w + ' 的发音', () => listen(c), c.w)
        : h('span', { class: 'pic-name' }, c.w);
      label.setAttribute('lang', 'en');
      // Measure each headword, not its length. This keeps the picture and the card size invariant.
      label.style.setProperty('--pic-em', Math.max(1, wordWidthEm(c.w) + .16).toFixed(3));
      return h('div', { class: 'pic-head' }, label, word(c)
        ? action('sound', '听发音', () => listen(c), icon('speaker', 'sm'))
        : h('small', { class: 'pic-extra', title: '补充词卡，词间暂无该词录音' }, '补充'));
    }
    function makeFav(c) {
      return favButton(word(c), 'pic-fav', () => focusCard(c));
    }
    function refreshFavorites() {
      for (const [c, n] of nodes) {
        const fav = n.querySelector('.pic-fav');
        if (fav && S.favSet().has(c.id) !== (fav.getAttribute('aria-pressed') === 'true'))
          fav.replaceWith(makeFav(c));
      }
    }
    function details(c) {
      stop();
      focusCard(c);
      const pool = groups[group].cards.map(word).filter(Boolean);
      openDetail(pool, pool.indexOf(word(c)));
    }
    function zoom(c) {
      stop();
      focusCard(c);
      const entry = { ...word(c), word: c.w, imageUrl: source(c), imageZoomUrl: null };
      const thumb = nodes.get(c)?.querySelector('.pic-art img');
      openLightbox(entry, { pureImage: masked(c), picture: c,
        preview: thumb?.naturalWidth > thumb?.naturalHeight ? thumb : null });
    }

    function card(c) {
      const w = word(c), hidden = masked(c);
      const alt = hidden ? '猜词配图' : c.alt;
      const index = group;
      const entries = groups[index].cards;
      const x = entries.indexOf(c) * 100 / Math.max(1, entries.length - 1);
      const img = h('img', { alt, width: 448, height: 448, draggable: 'false',
        decoding: 'async', fetchpriority: 'high' });
      const open = action('art', hidden ? '显示答案' : '翻看 ' + c.w + ' 的搭配和例句', () => flip(c), img);
      const art = h('div', { class: 'pic-art-wrap' }, open,
        h('span', { class: 'pic-sequence', 'aria-hidden': 'true' }, (entries.indexOf(c) + 1) + ' / ' + entries.length),
        button('zoom', '放大配图', () => zoom(c), icon('zoom', 'sm')));
      function loadPicture() {
        // Each cell is a square. The browser fetches and decodes this strip once for the whole group.
        let compact = web;
        if (compact) {
          img.style.objectFit = 'cover';
          img.style.objectPosition = x + '% center';
          preview(open, Number(c.art) - 1, 'picture', 16);
        }
        img.onload = () => {
          open.classList.remove('has-preview');
          if (index === group && nodes.get(c)?.isConnected && c === entries[0]) prepareNext(index, root.dataset.direction);
        };
        img.onerror = () => {
          if (!open.isConnected) return;
          if (compact) {
            compact = false;
            img.style.removeProperty('object-fit');
            img.style.removeProperty('object-position');
            img.src = source(c);
            return;
          }
          img.remove();
          const retry = button('retry', '重新加载配图', () => {
            retry.remove();
            open.append(img);
            loadPicture();
          }, icon('loop', 'sm'), '重新加载配图');
          art.append(retry);
        };
        img.src = compact ? sheet(index) : source(c);
      }
      loadPicture();
      const fullIpa = w?.ipa || c.ipa;
      const ipa = fullIpa.split(' · ')[0].replace(/^[a-z]+\.\s+/, '');
      const face = hidden
        ? h('div', { class: 'pic-question' },
            h('p', null, c.question), action('reveal', '显示答案', () => reveal(c), icon('eye'), '显示答案'),
            w ? action('sound', '听发音', () => listen(c), icon('speaker', 'sm')) : null)
        : h('div', { class: 'pic-caption' },
            head(c),
            h('div', { class: 'pic-phonetic', lang: 'en', title: fullIpa }, ipa),
            h('div', { class: 'pic-definition' },
              h('i', { lang: 'en' }, c.pos), h('b', { class: c.cn.length > 6 ? 'pic-long-gloss' : null }, c.cn), w ? makeFav(c) : null),
            action('cue', '翻看搭配和例句', () => flip(c),
              h('span', null, h('strong', null, c.tag), c.cue), h('span', { class: 'pic-flip-label' }, '例句', icon('loop', 'sm'))));
      const back = hidden ? null : h('section', { class: 'pic-back', inert: true,
        tabindex: '0', 'aria-label': c.w + ' 的用法，轻点卡片或按回车翻回正面',
        onclick: e => {
          if (e.target.closest('button,a,input,textarea,select,[role="button"]')) return;
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed && e.currentTarget.contains(selection.anchorNode)) return;
          flip(c, false);
        },
        onkeydown: e => {
          if (e.target !== e.currentTarget || !['Enter', ' ', 'Escape'].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.repeat) flip(c, false);
        } }, head(c),
        h('div', { class: 'pic-usage' },
          h('h4', null, '搭配'), h('p', { lang: 'en' }, c.pair), h('p', null, c.pairCN),
          h('h4', null, '例句'), h('p', { lang: 'en' }, c.sentence), h('p', null, c.zh),
          h('h4', null, '记忆提示'), h('p', null, c.short)),
        w ? h('div', { class: 'pic-back-actions' },
          button('detail', '打开词间词条', () => details(c), '词条详情', icon('right', 'sm'))) : null);
      const n = h('article', { class: 'pic-card', 'data-art': c.art, 'aria-label': hidden ? '待揭晓的词卡' : c.w },
        h('div', { class: 'pic-rotate' }, h('section', { class: 'pic-front' }, art, face), back));
      nodes.set(c, n);
      return n;
    }

    function directory() {
      if (picker?.open) return;
      stop();
      const rows = h('div', { class: 'pic-links', id: 'pic-results' });
      let category = groups[group].topic;
      const normalize = value => String(value || '').toLowerCase().normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '');
      const status = h('small', { class: 'pic-match', role: 'status' });
      const input = h('input', { type: 'search', placeholder: guessing ? '搜索主题、组名或组号' : '搜单词、中文释义、主题或组号',
        'aria-label': '搜索图解目录', 'aria-controls': 'pic-results', autocomplete: 'off', enterkeyhint: 'search',
        oninput: () => showTopic(category, input.value),
        onkeydown: e => {
          if (e.isComposing) return;
          if (wide.matches && e.key === 'ArrowDown' && rows.querySelector('.pic-link')) {
            e.preventDefault();
            rows.querySelector('.pic-link').focus();
            return;
          }
          if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); rows.querySelector('.pic-link')?.click(); }
          if (e.key === 'Escape' && input.value) {
            e.preventDefault();
            input.value = '';
            showTopic(category);
          }
        }
      });
      const topics = h('div', { class: 'pic-topics', role: 'group', 'aria-label': '主题' });
      const dialog = picker = h('dialog', { class: 'pic-dialog', 'aria-labelledby': 'pic-index-title',
        onkeydown: e => e.stopPropagation(),
        onclick: e => { if (e.target === dialog) dialog.close(); },
        onclose: () => { dialog.remove(); if (picker === dialog) picker = null; }
      }, h('div', { class: 'pic-index' },
        h('header', null,
          h('h2', { id: 'pic-index-title' }, '自然地理'), h('small', null, data.topics.length + ' 个主题 · ' + groups.length + ' 组'),
          button('close', '关闭目录', () => dialog.close(), icon('close'))),
        h('label', { class: 'pic-search' }, icon('search', 'sm'), input, status),
        h('div', { class: 'pic-contents' }, topics, rows)));
      function showTopic(t, query = '') {
        const q = normalize(query);
        category = t;
        topics.hidden = Boolean(q);
        Array.from(topics.children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === t)));
        rows.replaceChildren();
        const matches = [];
        for (const [i, g] of groups.entries()) {
          let match;
          if (!q) {
            if (t !== g.topic) continue;
          } else {
            const exact = c => [c.w, c.cn].some(v => normalize(v) === q);
            if (!guessing) match = g.cards.find(exact) || g.cards.find(c =>
              [c.w, c.cn, word(c)?.meaningZh].some(v => normalize(v).includes(q)));
            const number = /^(?:第)?0*(\d+)(?:组)?$/.exec(q);
            if (!match && !(number && Number(number[1]) === i + 1) &&
                ![data.topics[g.topic], g.name].some(v => normalize(v).includes(q))) continue;
            if (match && exact(match)) { matches.unshift({ i, g, match }); continue; }
          }
          matches.push({ i, g, match });
        }
        for (const { i, g, match } of matches) {
          const tile = h('span', { class: 'pic-tile', 'aria-hidden': 'true' });
          const lines = Math.ceil(groups.length / 10);
          tile.style.backgroundSize = '1000% ' + (lines * 100) + '%';
          tile.style.backgroundPosition = (i % 10 * 100 / 9) + '% ' + (Math.floor(i / 10) * 100 / (lines - 1)) + '%';
          const go = button('link', '第 ' + (i + 1) + ' 组 ' + g.name + (match ? ' ' + match.w : ''), () => {
            dialog.close();
            if (group !== i) goTo(i, match);
            else if (match) { focusCard(match); keepVisible(match); }
          }, h('span', { class: 'pic-index-no' }, pad(i)), tile,
          h('span', { class: 'pic-index-label' }, h('b', null, g.name), guessing ? null :
            h('small', null, match ? match.w + ' · ' + match.cn : g.cards.map(c => c.w).join(' · ')),
            i === group && !guessing && !q ? h('small', { class: 'pic-directory-hint' }, g.hint) : null),
          i === group ? icon('check', 'sm') : icon('right', 'sm'));
          if (i === group) go.setAttribute('aria-current', 'true');
          rows.append(go);
        }
        status.textContent = q ? matches.length + ' 组' : '';
        if (!matches.length) rows.append(h('p', { class: 'pic-empty' }, '没找到匹配的词组，试试其他关键词或组号。'));
        rows.scrollTop = 0;
      }
      data.topics.forEach((label, i) => topics.append(button('topic', label, () => showTopic(i),
        h('span', null, pad(i)), label)));
      showTopic(groups[group].topic);
      document.body.append(dialog);
      dialog.showModal();
      const currentTopic = topics.children[groups[group].topic];
      (wide.matches ? input : currentTopic).focus({ preventScroll: true });
      rows.addEventListener('keydown', e => {
        if (!wide.matches || e.isComposing || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
        const row = e.target.closest('.pic-link');
        if (!row) return;
        e.preventDefault();
        const next = e.key === 'ArrowUp' ? row.previousElementSibling || input : row.nextElementSibling;
        next?.focus();
      });
      currentTopic.scrollIntoView({ inline: 'center', block: 'nearest' });
      rows.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    }

    function goTo(i, focus) {
      if (!groups[i]) return;
      const dir = i > group ? 'next' : 'prev';
      const from = document.activeElement?.closest?.('.pic-pager button')?.className;
      const target = focus || groups[i].cards.find(word);
      stop();
      S.sfx('flip');
      draw(word(target) || groups[i].cards.map(word).find(Boolean), dir);
      focusCard(target);
      stage.scrollTop = 0;
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (from) {
        const restore = root.getElementsByClassName(from)[0];
        (restore && !restore.disabled ? restore : root.querySelector('.pic-progress')).focus({ preventScroll: true });
      }
      if (focus && focus !== groups[i].cards[0]) keepVisible(focus);
    }
    function jump(w) {
      const i = byWord.get(w?.id);
      if (i === undefined) return;
      const c = groups[i].cards.find(item => item.id === w.id);
      if (group !== i) goTo(i, c);
      else { stop(); focusCard(c); keepVisible(c); }
    }
    function toggleGuess() {
      const current = active;
      guessing = !guessing;
      revealed.clear();
      stop();
      draw(word(current) || groups[group].cards.map(word).find(Boolean));
      focusCard(current);
      root.querySelector('.pic-guess').focus({ preventScroll: true });
    }
    function pager() {
      const prev = button('prev', '上一组（←）', () => goTo(group - 1),
        h('span', null, icon('left')), h('b', null, groups[group - 1]?.name || '上一组'));
      const next = button('next', '下一组（→）', () => goTo(group + 1),
        h('b', null, groups[group + 1]?.name || '下一组'), h('span', null, icon('right')));
      prev.disabled = group === 0;
      next.disabled = group === groups.length - 1;
      prev.dataset.sfx = next.dataset.sfx = 'none';
      const index = button('progress', '打开分组目录', directory, icon('list', 'sm'),
        h('span', null, '第 ', h('b', null, pad(group)), ' / ' + groups.length + ' 组'),
        h('progress', { value: group + 1, max: groups.length, 'aria-label': '当前分组' }));
      index.setAttribute('aria-haspopup', 'dialog');
      const halt = action('stop-group', '停止本组播放', () => {
        stop();
        index.focus({ preventScroll: true });
      });
      halt.hidden = true;
      const rowJump = button('row-jump', '查看下一排词卡', () => moveRow(rowJump.hasAttribute('data-up')));
      rowJump.hidden = true;
      return h('nav', { class: 'pic-pager', 'aria-label': '切换词组' }, prev,
        h('div', { class: 'pic-center' }, index, halt, rowJump), next);
    }

    function onBackdrop(e) {
      if (!root?.isConnected) return;
      const background = wide.matches ? '.study-stage, .pic-page, .pic-grid, .pic-pager, .pic-header, .pic-center'
        : '.pic-page, .pic-grid';
      if (!e.target.matches(background)) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && root.contains(selection.anchorNode)) return;
      const currentCard = active;
      for (const [item, node] of nodes) {
        if (node.classList.contains('is-back')) flip(item, false);
      }
      if (active !== currentCard) focusCard(currentCard, true);
    }
    function draw(w, dir) {
      const idx = byWord.get(w?.id) ?? 0;
      if (idx === group && root?.isConnected && !dir && root.classList.contains('is-guessing') === guessing) {
        refreshFavorites();
        return;
      }
      if (idx !== group) revealed.clear();
      unbind?.();
      nodes.clear();
      group = idx;
      const g = groups[group];
      active = g.cards.find(c => c.id === w?.id) || g.cards.find(word);
      const chapter = button('directory', '选择主题和词组', directory,
        icon('list', 'sm'), h('span', { class: 'pic-section-name' }, data.topics[g.topic]),
        h('span', { class: 'pic-short-name' }, g.name), icon('down', 'sm'));
      chapter.setAttribute('aria-haspopup', 'dialog');
      chapter.title = data.topics[g.topic] + ' · ' + g.name + ' · 选择主题和词组';
      const guessLabel = guessing ? '退出猜词' : '看图猜词';
      const guess = button('guess', guessLabel + '（H）', toggleGuess, icon(guessing ? 'eye-off' : 'eye', 'sm'), guessLabel);
      guess.setAttribute('aria-pressed', String(guessing));
      playlist = action('listen', '听这组', () => listen(), icon('play', 'sm'), '听这组');
      const grid = h('div', { class: 'pic-grid', 'data-count': g.cards.length }, g.cards.map(card));
      nodes.get(active)?.classList.add('is-current');
      root = h('section', { class: 'pic-page' + (guessing ? ' is-guessing' : ''), 'data-group': idx + 1, 'aria-labelledby': 'pic-title' },
        h('header', { class: 'pic-header' }, chapter,
          h('div', { class: 'pic-title', 'aria-live': 'polite', 'aria-atomic': 'true' },
            h('h2', { id: 'pic-title' }, g.name), h('p', null, g.hint)),
          h('div', { class: 'pic-tools' }, guess, playlist)),
        grid, pager());
      stage.addEventListener('click', onBackdrop);
      root.dataset.direction = dir || 'next';
      rowObserver?.disconnect();
      clearTimeout(rowTimer);
      stage.replaceChildren(root);
      if (g.cards.length > 3) {
        grid.addEventListener('scroll', onRowScroll, { passive: true });
        if (window.ResizeObserver) {
          rowObserver = new ResizeObserver(syncRows);
          rowObserver.observe(grid);
        }
        syncRows();
      }
      window.addEventListener('scroll', onScroll, { passive: true });
      syncPlayback();
      unbind = swipe?.(grid, { onPrev: () => goTo(group - 1), onNext: () => goTo(group + 1) });
      if (!dir && active !== g.cards[0]) {
        const currentRoot = root;
        requestAnimationFrame(() => { if (currentRoot === root && currentRoot.isConnected) keepVisible(active); });
      }
      if (dir && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const offset = dir === 'next' ? 14 : -14;
        grid.animate([{ opacity: .36, transform: 'translateX(' + offset + 'px)' },
          { opacity: 1, transform: 'none' }], { duration: 225, easing: 'cubic-bezier(.2,.7,.24,1)' });
      }
    }
    function key(e) {
      if (!root?.isConnected || picker?.open || e.defaultPrevented) return;
      const k = e.key.toLowerCase();
      if (e.target.closest('button,a,[role="button"]') && (k === ' ' || k === 'enter')) return;
      const entry = word(active);
      if (k === 'arrowleft' || k === 'arrowright') goTo(group + (k === 'arrowleft' ? -1 : 1));
      else if (e.repeat) return;
      else if (wide.matches && (k === 'arrowup' || k === 'arrowdown') &&
               !root.querySelector('.pic-row-jump').hidden && !e.target.closest('.pic-back')) {
        moveRow(k === 'arrowup');
      }
      else if (k === 'enter') flip(active);
      else if (k === 'h') toggleGuess();
      else if (k === ' ') entry ? listen(active) : toast('这张补充卡暂无词间录音');
      else if (k === 's') nodes.get(active)?.querySelector('.pic-fav')?.click();
      else if (k === 'n' && entry && !masked(active)) { stop(); note(entry); }
      else if (k === 'escape' && (playing || playingGroup)) stop();
      else if (['t', 'c', 'q'].includes(k)) switchMode({ t: 'typing', c: 'cloze', q: 'quiz' }[k]);
      else return;
      e.preventDefault();
    }
    function leave() {
      stage.removeEventListener('click', onBackdrop);
      clearTimeout(rowTimer);
      rowObserver?.disconnect();
      clearTimeout(settleTimer);
      window.removeEventListener('scroll', onScroll);
      clearTimeout(aheadTimer);
      stop();
      unbind?.();
      unbind = null;
      if (picker?.open) picker.close();
      group = -1;
      guessing = false;
      active = root = playlist = null;
      revealed.clear();
      nodes.clear();
    }
    return { draw, key, stop, leave, jump, followVisible, refreshFavorites, get guessing() { return guessing; },
      canCount: w => active?.id === w.id && !masked(active) && !playingGroup };
  }
  window.CijianIllustrated = { hasChapter, create, warmGroup, previewStudy };
})();

