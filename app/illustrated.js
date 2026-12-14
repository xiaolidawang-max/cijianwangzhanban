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
  const word = c => c?.id && S.byId.get(c.id);
  const hasChapter = chapter => chapter === data?.chapter && byWord.size > 0;

  function create({ stage, h, icon, favButton, wordWidthEm, playWord, toast, swipe,
    openLightbox, openDetail, select, note, switchMode }) {
    let group = -1, active, guessing = false, unbind, picker, root, playlist;
    let run = 0, playing = null, playingGroup = false;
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

    function focusCard(c) {
      if (!c || !nodes.has(c)) return;
      active = c;
      for (const [item, node] of nodes) node.classList.toggle('is-current', item === c);
      select(word(c));
    }
    function keepVisible(c) {
      const node = nodes.get(c);
      if (!node) return;
      const box = node.getBoundingClientRect();
      const top = document.querySelector('.study-top')?.offsetHeight || 0;
      const bottom = document.querySelector('.mobile-tabbar')?.getBoundingClientRect().height || 0;
      if (box.top < top || box.bottom > innerHeight - bottom - 54)
        node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    }
    function syncPlayback() {
      if (playlist) {
        playlist.setAttribute('aria-pressed', String(playingGroup));
        playlist.replaceChildren(icon(playingGroup ? 'stop' : 'play', 'sm'), playingGroup ? '停止' : '听这组');
        playlist.title = playlist.ariaLabel = playingGroup ? '停止播放' : '用词间发音依次朗读本组单词';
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
      const toggle = c ? playing === c && !playingGroup : playingGroup;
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
        if (!ok) break;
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
      if (hadFocus) node.querySelector(showing ? '.pic-return' : '.pic-art').focus({ preventScroll: true });
      S.sfx('flip');
    }
    function reveal(c) {
      revealed.add(c);
      const old = nodes.get(c);
      const hadFocus = old.contains(document.activeElement);
      const node = card(c);
      old.replaceWith(node);
      focusCard(c);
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
      openLightbox(entry, { pureImage: masked(c), picture: c });
    }

    function card(c) {
      const w = word(c), hidden = masked(c);
      const alt = hidden ? '猜词配图' : c.alt;
      const img = h('img', { alt, src: source(c), width: 824, height: 824, draggable: 'false',
        onerror: e => e.currentTarget.replaceWith(h('span', { class: 'pic-fallback' }, alt)) });
      const art = h('div', { class: 'pic-art-wrap' },
        action('art', hidden ? '显示答案' : '翻看 ' + c.w + ' 的搭配和例句', () => flip(c), img),
        button('zoom', '放大配图', () => zoom(c), icon('zoom', 'sm')));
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
              h('span', null, h('strong', null, c.tag), c.cue), icon('loop', 'sm')));
      const back = hidden ? null : h('section', { class: 'pic-back', inert: true,
        'aria-label': c.w + ' 的用法' }, head(c),
        h('div', { class: 'pic-usage' },
          h('h4', null, '搭配'), h('p', { lang: 'en' }, c.pair), h('p', null, c.pairCN),
          h('h4', null, '例句'), h('p', { lang: 'en' }, c.sentence), h('p', null, c.zh),
          h('h4', null, '记忆提示'), h('p', null, c.short)),
        h('div', { class: 'pic-back-actions' },
          action('return', '翻回正面', () => flip(c, false), icon('loop', 'sm'), '翻回'),
          w ? button('detail', '打开词间词条', () => details(c), '词条详情', icon('right', 'sm')) : null));
      const n = h('article', { class: 'pic-card', 'data-art': c.art, 'aria-label': hidden ? '待揭晓的词卡' : c.w },
        h('div', { class: 'pic-rotate' }, h('section', { class: 'pic-front' }, art, face), back));
      nodes.set(c, n);
      return n;
    }

    function directory() {
      if (picker?.open) return;
      stop();
      const rows = h('div', { class: 'pic-links' });
      const topics = h('div', { class: 'pic-topics', role: 'group', 'aria-label': '主题' });
      const dialog = picker = h('dialog', { class: 'pic-dialog', 'aria-labelledby': 'pic-index-title',
        onkeydown: e => e.stopPropagation(),
        onclick: e => { if (e.target === dialog) dialog.close(); },
        onclose: () => { dialog.remove(); if (picker === dialog) picker = null; }
      }, h('div', { class: 'pic-index' },
        h('header', null,
          h('h2', { id: 'pic-index-title' }, '自然地理'), h('small', null, data.topics.length + ' 个主题 · ' + groups.length + ' 组'),
          button('close', '关闭目录', () => dialog.close(), icon('close'))),
        h('div', { class: 'pic-contents' }, topics, rows)));
      function showTopic(t) {
        Array.from(topics.children).forEach((b, i) => b.setAttribute('aria-pressed', String(i === t)));
        rows.replaceChildren();
        for (const [i, g] of groups.entries()) {
          if (t !== g.topic) continue;
          const go = button('link', '第 ' + (i + 1) + ' 组 ' + g.name, () => {
            dialog.close();
            if (group !== i) goTo(i);
          }, h('span', { class: 'pic-index-no' }, pad(i)),
          h('img', { alt: '', src: source(g.cards[0]), width: 46, height: 46 }),
          h('span', { class: 'pic-index-label' }, h('b', null, g.name), guessing ? null :
            h('small', { lang: 'en' }, g.cards.map(c => c.w).join(' · '))),
          i === group ? icon('check', 'sm') : icon('right', 'sm'));
          if (i === group) go.setAttribute('aria-current', 'true');
          rows.append(go);
        }
        rows.scrollTop = 0;
      }
      data.topics.forEach((label, i) => topics.append(button('topic', label, () => showTopic(i),
        h('span', null, pad(i)), label)));
      showTopic(groups[group].topic);
      document.body.append(dialog);
      dialog.showModal();
      const currentTopic = topics.children[groups[group].topic];
      currentTopic.focus({ preventScroll: true });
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
      draw(word(target), dir);
      focusCard(target);
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (from) {
        const restore = root.getElementsByClassName(from)[0];
        (restore && !restore.disabled ? restore : root.querySelector('.pic-progress')).focus({ preventScroll: true });
      }
      if (focus) keepVisible(focus);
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
      return h('nav', { class: 'pic-pager', 'aria-label': '切换词组' }, prev, index, next);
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
        icon('list', 'sm'), data.topics[g.topic], icon('down', 'sm'));
      chapter.setAttribute('aria-haspopup', 'dialog');
      const guess = button('guess', '看图猜词（H）', toggleGuess, icon(guessing ? 'eye-off' : 'eye', 'sm'), '看图猜词');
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
      stage.replaceChildren(root);
      syncPlayback();
      unbind = swipe?.(grid, { onPrev: () => goTo(group - 1), onNext: () => goTo(group + 1) });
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
    return { draw, key, stop, leave, jump, refreshFavorites, get guessing() { return guessing; },
      canCount: w => active?.id === w.id && !masked(active) && !playingGroup };
  }
  window.CijianIllustrated = { hasChapter, create };
})();

