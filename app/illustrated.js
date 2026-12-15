/* Picture groups are a reading mode. All official entries, audio and bookmarks
   belong to CijianStore. Extra comparison cards never enter the review queue. */
(() => {
  'use strict';
  const S = window.CijianStore;
  const pad = i => String(i + 1).padStart(2, '0');

  // Only retry pictures still mounted on this page. A network change must
  // never move the cursor, reveal a word, submit a draft or start audio.
  const retries = new WeakMap();
  const offline = () => location.protocol !== 'file:' && navigator.onLine === false;
  function retryPicture(h, icon, load) {
    const waiting = offline();
    const label = waiting ? '配图未缓存，联网后自动加载，也可以点此重试' : '重新加载配图';
    const button = h('button', { class: 'pic-retry' + (waiting ? ' is-offline' : ''),
      type: 'button', title: label, 'aria-label': label, 'data-sfx': 'none',
      onclick: event => { event.stopPropagation(); retry(); },
      onkeydown: event => event.stopPropagation()
    }, icon(waiting ? 'image' : 'loop', 'sm'),
      waiting ? [h('span', null, '配图未缓存'), h('small', null, '联网后自动加载')] : '重新加载配图');
    function retry() {
      if (!button.isConnected) return;
      const focus = document.activeElement === button;
      const parent = button.closest('.pic-art-wrap, .art');
      retries.delete(button);
      button.remove();
      load();
      if (focus) (parent?.querySelector('.pic-art') || parent)?.focus({ preventScroll: true });
    }
    retries.set(button, retry);
    return button;
  }
  let networkEpoch = 0;
  function reconnect() {
    if (offline()) return;
    // A worker may regain network access a little after the page. Retry only
    // failed frames for a bounded time. In-flight and loaded images have no button.
    const epoch = ++networkEpoch;
    for (const delay of [60, 480, 1650]) setTimeout(() => {
      if (epoch !== networkEpoch || offline()) return;
      document.querySelectorAll('.pic-retry').forEach(button => retries.get(button)?.());
    }, delay);
  }
  window.addEventListener('offline', () => { networkEpoch++; });
  window.addEventListener('online', reconnect);
  window.addEventListener('pageshow', event => { if (event.persisted) reconnect(); });

  const word = c => c?.id && S.byId.get(c.id);
  const pictureButton = h => (cls, label, action, ...kids) => h('button', {
    class: 'pic-' + cls, type: 'button', 'aria-label': label, title: label, onclick: action
  }, kids);

  // The only persistent preference is the view. Neither order changes the dictionary or its review queue.
  const ORDER_KEY = 'cijian.picture.order.v1';
  const preferredOrder = () => S.ls.get(ORDER_KEY, 'group') === 'book' ? 'book' : 'group';
  const bookLabel = c => String(c.bookNo ?? c.afterNo).padStart(3, '0') + (c.bookNo == null ? '附' : '');
  function orderPicker(h, current, change) {
    const control = h('div', { class: 'pic-order', role: 'group', 'aria-label': '词卡排列方式' });
    for (const [value, long, short] of [['group', '主题分组', '分组'], ['book', '原书顺序', '顺序']]) {
      control.append(h('button', { type: 'button', 'data-order': value, 'aria-label': long, title: long,
        'aria-pressed': String(current === value),
        onclick: () => {
          if (current === value) return;
          current = value;
          for (const b of control.children) b.setAttribute('aria-pressed', String(b.dataset.order === value));
          S.ls.set(ORDER_KEY, value);
          change(value);
        }
      }, h('span', { class: 'pic-order-long' }, long), h('span', { class: 'pic-order-short' }, short)));
    }
    return control;
  }

  // The printed number is independent from the audio ID, artwork ID and position in a topic.
  function sequenceFor(data) {
    const original = new Map();
    const cards = data.groups.flatMap((g, i) => {
      g.cards.forEach(c => original.set(c, i));
      return g.cards;
    });
    const rank = c => c.bookNo ?? c.afterNo + .5;
    if (cards.some(c => !Number.isFinite(rank(c)))) return { original };
    cards.sort((a, b) => rank(a) - rank(b));
    const pages = [], location = new Map(), first = cards[0].bookNo;
    for (const c of cards) {
      // An unnumbered comparison stays immediately after its counterpart, on the same page.
      const i = Math.floor(((c.bookNo ?? c.afterNo) - first) / 3);
      if (!pages[i]) pages[i] = { cards: [] };
      pages[i].cards.push(c);
      location.set(c, i);
    }
    for (const page of pages) {
      const numbered = page.cards.filter(c => c.bookNo != null);
      const first = numbered[0].bookNo, last = numbered.at(-1).bookNo;
      page.range = first === last ? String(first) : first + '–' + last;
      page.name = '第 ' + page.range + ' 词';
      page.hint = [...new Set(page.cards.map(c => data.groups[original.get(c)].name))].join(' · ');
    }
    return { original, cards, pages, location };
  }

  // Both reading modes use the course order and the same ID-based jump targets.
  function openDirectory({ h, icon, chapter, currentId, group = -1, guessing = false, selectChapter, openGroup,
    currentCard, initialOrder = preferredOrder(), onOrder, chaptersFirst = false, jumpFirst = false }) {
    let order = initialOrder;
    const button = pictureButton(h);
    const wide = matchMedia('(min-width:961px)');
    // Previewing another chapter must not move the reader or change the saved word.
    const books = S.chapters.map((ch, n) => ({
      ...ch, n, label: pad(n) + ' ' + ch.name, words: S.byChapter.get(ch.id) || [],
      pictures: chapters.get(ch.id)
    }));
    const normalize = v => String(v || '').toLowerCase().normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '').replace(/([a-z])[-‐‑–](?=[a-z])/g, '$1').replace(/\s+/g, '');
    // Only build the spelling cache if the reader actually searches for a word.
    const spellings = new Map();
    function variants(w) {
      if (!w) return [];
      if (!spellings.has(w.id)) spellings.set(w.id, S.altSpellingsOf?.(w) || []);
      return spellings.get(w.id);
    }
    let selected = books.find(b => b.id === chapter);
    if (currentId && selected.pictures) {
      group = selected.pictures.data.groups.findIndex(g => g.cards.some(c => c.id === currentId));
    }
    const positions = new Map([[chapter, selected.pictures?.data.groups[group]?.topic ?? 0]]);
    const compact = matchMedia('(max-width:760px)');
    const rows = h('div', { class: 'pic-links', id: 'pic-results', role: 'group', 'aria-label': '目录内容' });
    // A word result needs its own picture. Fetch only thumbnails in the visible
    // part of a long list and drop queued work when the search changes.
    const paintTile = tile => { tile.style.backgroundImage = 'url("' + tile.dataset.src + '")'; };
    const thumbnails = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting && entry.target.isConnected) {
        paintTile(entry.target);
        thumbnails.unobserve(entry.target);
      }
    }, { root: rows, rootMargin: '45px' }) : null;
    const topics = h('div', { class: 'pic-topics', role: 'group', 'aria-label': '主题' });
    const bookList = h('div', { class: 'pic-chapters', id: 'pic-chapters', role: 'group', 'aria-label': '全书章节' });
    const status = h('small', { class: 'pic-match', role: 'status' });
    const chapterName = h('h3', { class: 'pic-book-name' });
    const stats = h('small', { class: 'pic-book-stats' });
    const sort = orderPicker(h, order, next => {
      order = next;
      onOrder?.(next);
      render();
      align();
    });
    const start = button('chapter-start', '进入本章', () => {
      if (selected.pictures) {
        const { sequence, data } = selected.pictures;
        const c = order === 'book' && sequence.cards ? sequence.cards[0] : data.groups[0].cards.find(word);
        chooseGroup(selected, sequence.original.get(c), c);
      }
      else chooseWord(selected, 0);
    });
    const switcher = button('chapter-switch', '切换章节', () => pickChapter(!isPicking()));
    switcher.setAttribute('aria-controls', bookList.id);
    switcher.setAttribute('aria-expanded', 'false');
    const input = h('input', { type: 'search', placeholder: guessing ? '搜词号、章节、主题或组名' : '搜单词、释义、词号、组名或章节',
      'aria-label': '搜索全书目录', 'aria-controls': 'pic-results', autocomplete: 'off', enterkeyhint: 'search',
      oninput: () => { if (isPicking()) pickChapter(false, false); render(); },
      onkeydown: e => {
        if (e.isComposing) return;
        if (e.key === 'ArrowDown' && rows.querySelector('.pic-link') && !isPicking()) {
          e.preventDefault();
          rows.querySelector('.pic-link').focus();
        }
        if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); rows.querySelector('.pic-link')?.click(); }
      }
    });
    const contents = h('div', { class: 'pic-contents' }, topics, rows);
    const book = h('div', { class: 'pic-book' }, bookList,
      h('div', { class: 'pic-book-head' }, chapterName, switcher, stats, sort, start), contents);
    const dialog = h('dialog', { class: 'pic-dialog', 'aria-labelledby': 'pic-index-title',
      onkeydown: e => {
        e.stopPropagation();
        if (e.key !== 'Escape' || e.isComposing) return;
        if (isPicking()) { e.preventDefault(); pickChapter(false); }
        else if (input.value) { e.preventDefault(); input.value = ''; render(); input.focus(); }
      },
      onclick: e => { if (e.target === dialog) dialog.close(); },
      onclose: () => {
        thumbnails?.disconnect();
        compact.removeEventListener('change', onResize);
        dialog.remove();
      }
    }, h('div', { class: 'pic-index' },
      h('header', null,
        h('div', { class: 'pic-index-title' }, h('h2', { id: 'pic-index-title' }, '全书目录'), h('small', null, books.length + ' 章')),
        h('label', { class: 'pic-search' }, icon('search', 'sm'), input, status),
        h('div', { class: 'pic-directory-tools' },
          h('a', { class: 'pic-atlas', href: '../gallery.html', 'aria-label': '打开全书画册' }, '全书画册', icon('arrow', 'sm')),
          button('close', '关闭目录', () => dialog.close(), icon('close')))), book));

    function isPicking() { return book.classList.contains('is-picking'); }
    function pickChapter(open, focus = true) {
      book.classList.toggle('is-picking', open);
      switcher.setAttribute('aria-expanded', String(open));
      if (!focus) return;
      const dest = open ? bookList.children[selected.n] : switcher;
      dest.focus({ preventScroll: true });
      if (open) dest.scrollIntoView({ block: 'nearest' });
    }
    function onResize() {
      pickChapter(false, false);
      align();
    }
    function align() {
      if (!dialog.open) return;
      if (!compact.matches) bookList.children[selected.n]?.scrollIntoView({ block: 'nearest' });
      topics.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      rows.querySelector('[aria-current]')?.scrollIntoView({ block: jumpFirst || order === 'book' ? 'center' : 'nearest' });
    }
    function browse(b) {
      selected = b;
      input.value = '';
      if (isPicking()) pickChapter(false);
      render();
      align();
    }
    for (const b of books) {
      const count = b.pictures?.sequence.cards?.length;
      const size = count ? count + ' 张' : b.words.length + ' 词';
      const btn = button('chapter', '第 ' + (b.n + 1) + ' 章 ' + b.name + '，' + (count ? size + '词卡' : size), () => browse(b),
        h('span', { class: 'pic-index-no' }, pad(b.n)), h('span', null, b.name),
        h('small', null, size));
      btn.dataset.chapter = b.id;
      if (b.id === chapter) btn.setAttribute('aria-current', 'location');
      bookList.append(btn);
    }
    function chooseWord(b, index) {
      if (!b.words[index]) return;
      dialog.close();
      selectChapter(b.id, index, { fromBook: true });
    }
    function chooseGroup(b, i, match) {
      const g = b.pictures.data.groups[i];
      if (b.id === chapter && openGroup) {
        dialog.close();
        openGroup(i, match);
        return;
      }
      const card = match || g.cards.find(word);
      const { sequence } = b.pictures;
      const selectedPage = order === 'book' && sequence.pages ? sequence.pages[sequence.location.get(card)] : g;
      const anchor = word(card) || selectedPage.cards.map(word).find(Boolean);
      const index = b.words.indexOf(anchor);
      if (index < 0) return;
      dialog.close();
      selectChapter(b.id, index, { card, guessing });
    }
    function wordRow(b, i, searching) {
      const w = b.words[i];
      const go = button('link', b.name + ' ' + w.word + ' ' + w.meaningZh, () => chooseWord(b, i),
        h('span', { class: 'pic-index-no' }, String(i + 1).padStart(2, '0')),
        h('span', { class: 'pic-index-label' }, h('b', { lang: 'en' }, w.word),
          h('small', null, (searching ? b.label + ' · ' : '') + w.meaningZh)), icon('right', 'sm'));
      if (w.id === currentId) go.setAttribute('aria-current', 'true');
      return go;
    }
    function bookRow(b, c, searching) {
      const { data, sequence } = b.pictures;
      const i = sequence.original.get(c);
      const groupName = data.groups[i].name;
      const number = bookLabel(c);
      const label = guessing ? '待猜词卡' : c.w;
      const selectedCard = chapter === b.id && (currentCard ? currentCard === c : !!c.id && c.id === currentId);
      const go = button('link', b.name + ' 第 ' + number + ' 词 ' + label, () => chooseGroup(b, i, c),
        h('span', { class: 'pic-index-no' }, number),
        h('span', { class: 'pic-index-label' },
          h('b', { lang: guessing ? 'zh' : 'en' }, label),
          h('small', null, searching ? b.label + (guessing ? '' : ' · ' + c.cn) : guessing ? '原书顺序' : c.cn)),
        guessing ? null : h('small', { class: 'pic-original-group' }, groupName),
        icon(selectedCard ? 'check' : 'right', 'sm'));
      go.classList.add('pic-book-row');
      go.dataset.art = c.art;
      if (selectedCard) go.setAttribute('aria-current', 'true');
      return go;
    }
    // The progress control indexes the local pages. The topic menu still
    // browses themes, and the header is the book-wide chapter switcher.
    function setTargetOrder(next) {
      if (order === next) return;
      order = next;
      S.ls.set(ORDER_KEY, order);
      onOrder?.(order);
    }
    function pageRow(b, i) {
      const sequence = b.pictures.sequence, page = sequence.pages[i], first = page.cards[0];
      const here = b.id === chapter && (currentCard ? page.cards.includes(currentCard) : page.cards.some(c => c.id === currentId));
      const line = guessing ? page.name : page.cards.map(c => c.w).join(' · ');
      const go = button('link', b.name + ' 第 ' + (i + 1) + ' 页，' + page.name, () => {
        setTargetOrder('book');
        chooseGroup(b, sequence.original.get(first), first);
      }, h('span', { class: 'pic-index-no' }, pad(i) + ' 页'),
        h('span', { class: 'pic-index-label' }, h('b', null, line), h('small', null, guessing ? b.label : page.name + ' · ' + page.hint)),
        icon(here ? 'check' : 'right', 'sm'));
      go.classList.add('pic-book-row', 'pic-page-row');
      go.dataset.page = String(i + 1);
      if (here) go.setAttribute('aria-current', 'true');
      return go;
    }
    function groupRow(b, i, match, searching) {
      const { data: info, version: imageVersion } = b.pictures;
      const g = info.groups[i];
      const current = chapter === b.id && group === i;
      const tile = h('span', { class: 'pic-tile', 'aria-hidden': 'true' });
      if (match) {
        tile.dataset.src = './illustrations/' + b.id + '/' + match.art + '.webp' + imageVersion;
        tile.style.backgroundSize = 'cover';
        if (thumbnails) thumbnails.observe(tile);
        else paintTile(tile);
      } else {
        tile.style.backgroundImage = 'url("./illustrations/' + b.id + '-index.webp' + imageVersion + '")';
        const lines = Math.ceil(info.groups.length / 10);
        tile.style.backgroundSize = '1000% ' + (lines * 100) + '%';
        tile.style.backgroundPosition = (i % 10 * 100 / 9) + '% ' + (Math.floor(i / 10) * 100 / Math.max(1, lines - 1)) + '%';
      }
      const go = button('link', b.name + ' 第 ' + (i + 1) + ' 组 ' + g.name + (match ? ' ' + match.w : ''),
        () => {
          // An explicit group request should land on that group even from book order.
          if (!match) setTargetOrder('group');
          chooseGroup(b, i, match);
        }, h('span', { class: 'pic-index-no' }, match ? bookLabel(match) : pad(i) + (searching ? ' 组' : '')), tile,
        h('span', { class: 'pic-index-label' }, h('b', null, match ? match.w + ' · ' + match.cn : g.name),
          searching ? h('small', null, b.label + ' · ' + (match ? g.name : info.topics[g.topic])) :
            guessing ? null : h('small', null, g.cards.map(c => c.w).join(' · ')),
          current && !guessing && !searching ? h('small', { class: 'pic-directory-hint' }, g.hint) : null),
        current ? icon('check', 'sm') : icon('right', 'sm'));
      if (match) {
        go.dataset.art = match.art;
        go.setAttribute('aria-label', b.name + ' 第 ' + bookLabel(match) + ' 词 ' + match.w + '，第 ' + (i + 1) + ' 组');
        go.title = go.getAttribute('aria-label');
      }
      if (current && (!match || (currentCard ? currentCard === match : match.id === currentId))) go.setAttribute('aria-current', 'true');
      return go;
    }
    function showTopic(t) {
      const info = selected.pictures.data;
      positions.set(selected.id, t);
      Array.from(topics.children).forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === t)));
      rows.replaceChildren();
      info.groups.forEach((g, i) => { if (g.topic === t) rows.append(groupRow(selected, i)); });
      rows.scrollTop = 0;
      align();
    }
    // Prefer exact spellings over fragments. Ambiguous group numbers stay in the previewed chapter.
    function search(q) {
      const hits = [];
      const spelling = input.value.trim().toLowerCase().normalize('NFC');
      const cardRank = c => {
        if (c.w.toLowerCase().normalize('NFC') === spelling) return -1;
        const w = word(c);
        return rank(c.w, c.cn, w?.meaningZh, ...variants(w));
      };
      // The book uses three- and four-digit labels. Short bare numbers still
      // refer to a group in the selected chapter when browsing by topic.
      const numbered = q.replace(/^(?:no\.?|#|词号|编号)(\d+)$/, '$1词')
        .replace(/^(\d+)\.5$/, '$1附');
      const number = /^(?:第)?0*(\d+)(组|页|词|附)?$/.exec(numbered);
      const byChapter = /^(?:第)?0*(\d+)章$/.exec(q);
      const numeral = n => {
        const digits = '〇一二三四五六七八九';
        if (n < 10) return digits[n];
        if (n > 99) return String(n);
        return (n < 20 ? '' : digits[Math.floor(n / 10)]) + '十' + (n % 10 ? digits[n % 10] : '');
      };
      const rank = (...fields) => {
        let best = Infinity;
        for (const value of fields) {
          const s = normalize(value);
          if (s === q) return 0;
          if (s.startsWith(q)) best = 1;
          else if (s.includes(q)) best = Math.min(2, best);
        }
        return best;
      };
      const add = (b, score, make) => {
        if (Number.isFinite(score)) hits.push({ score: score * 2 + Number(b.id !== selected.id), make });
      };
      for (const b of books) {
        const sequential = order === 'book' && b.pictures?.sequence.cards;
        if (number) {
          const label = number[2];
          const n = Number(number[1]);
          const padded = /^0\d{2,}$/.test(q);
          const asPage = label === '页' || (!label && !padded && order === 'book' && jumpFirst);
          if (asPage && b.id === selected.id && b.pictures?.sequence.pages?.[n - 1]) {
            add(b, 0, () => pageRow(b, n - 1));
          }
          if (label === '页') continue;
          const asGroup = label === '组' || (!label && !padded && order === 'group');
          if (asGroup && b.id === selected.id) {
            if (b.pictures?.data.groups[n - 1]) add(b, 0, () => groupRow(b, n - 1, null, true));
            else if (!guessing && !b.pictures && b.words[n - 1]) add(b, 0, () => wordRow(b, n - 1, true));
          }
          // Unqualified digits can identify a printed card from either layout.
          // Keep an ambiguous group number first when browsing by topic.
          if (label !== '组') {
            const match = b.pictures?.sequence.cards?.find(c =>
              (label === '附' ? c.afterNo : c.bookNo) === n);
            if (match) add(b, asGroup || asPage ? 1 : 0, () => bookRow(b, match, true));
          }
          continue;
        }
        const chNo = b.n + 1;
        const chapterRank = (byChapter && Number(byChapter[1]) === chNo) || q === '第' + numeral(chNo) + '章'
          ? 0 : rank(b.name, b.label, '第' + numeral(chNo) + '章' + b.name);
        add(b, chapterRank, () => button('link', '查看' + b.name + '目录', () => browse(b),
          icon('list', 'sm'), h('span', { class: 'pic-index-label' }, h('b', null, b.label),
            h('small', null, sequential ? sequential.length + ' 张词卡'
              : b.pictures ? b.pictures.data.groups.length + ' 组' : '精读 · ' + b.words.length + ' 词')),
          icon('right', 'sm')));
        if (sequential) {
          const { data: info, sequence } = b.pictures;
          for (const c of sequence.cards) {
            const g = info.groups[sequence.original.get(c)];
            const rankWord = guessing ? Infinity : cardRank(c);
            const rankTopic = rank(g.name, info.topics[g.topic]);
            add(b, Math.min(rankWord, rankTopic + 3), () => bookRow(b, c, true));
          }
        } else if (b.pictures) {
          const { topics: names, groups: sets } = b.pictures.data;
          sets.forEach((g, i) => {
            const gRank = rank(g.name, names[g.topic]);
            let matched = false;
            if (!guessing) for (const c of g.cards) {
              const score = cardRank(c);
              if (!Number.isFinite(score)) continue;
              matched = true;
              add(b, score, () => groupRow(b, i, c, true));
            }
            if (!matched || gRank === 0) add(b, gRank, () => groupRow(b, i, null, true));
          });
        } else if (!guessing) {
          b.words.forEach((w, i) => add(b, rank(w.word, w.meaningZh), () => wordRow(b, i, true)));
        }
      }
      hits.sort((a, b) => a.score - b.score);
      status.textContent = hits.length + ' 项';
      if (!hits.length) {
        rows.append(h('p', { class: 'pic-empty' }, guessing ? '猜词时可搜章节、主题、组号、页码和词号。' :
          '未找到匹配项。试试「第5章」「第2组」「第10页」或「615」。',
          button('clear-query', '清空搜索，返回目录', () => {
            input.value = ''; render(); align();
            (compact.matches && !jumpFirst ? switcher : input).focus({ preventScroll: true });
          }, '返回目录')));
        return;
      }
      let offset = 0;
      const more = button('more', '显示更多结果', () => appendPage(true), '显示更多结果');
      function appendPage(restore) {
        more.remove();
        const batch = hits.slice(offset, offset + 60).map(hit => hit.make());
        rows.append(...batch);
        offset += batch.length;
        if (offset < hits.length) rows.append(more);
        if (restore) batch[0]?.focus();
      }
      appendPage(false);
    }
    function render() {
      thumbnails?.disconnect();
      const q = normalize(input.value);
      const { pictures, words, label, id } = selected;
      for (const btn of bookList.children) btn.setAttribute('aria-pressed', String(btn.dataset.chapter === id));
      chapterName.textContent = q ? '全书搜索' : label;
      switcher.replaceChildren(label, icon('down', 'sm'));
      switcher.setAttribute('aria-label', '切换章节，当前' + label);
      const listing = order === 'book' && pictures?.sequence.cards;
      sort.hidden = !!q || !pictures?.sequence.cards;
      input.placeholder = listing
        ? guessing ? '搜词号、章节或主题' : '搜词号、单词、释义或章节'
        : guessing ? '搜词号、章节、主题或组名' : '搜单词、释义、词号、组名或章节';
      if (jumpFirst && pictures) {
        const label = listing ? '页码' : '组号';
        dialog.querySelector('#pic-index-title').textContent = listing ? '跳到指定页' : '跳到指定组';
        input.placeholder = '输入' + label + ' 1–' + (listing ? pictures.sequence.pages.length : pictures.data.groups.length)
          + (guessing ? ' 或搜词号' : ' 或搜单词');
      }
      stats.textContent = q ? '' : listing ? listing.length + ' 张词卡' : pictures ? pictures.data.topics.length + ' 个主题 · ' +
        pictures.data.groups.length + ' 组' : '词卡精读 · ' + words.length + ' 词';
      start.hidden = !!q;
      start.replaceChildren(pictures ? '从头学' : '进入精读', icon('arrow', 'sm'));
      start.setAttribute('aria-label', (pictures ? '从头学习' : '打开词卡精读') + selected.name);
      status.textContent = '';
      book.classList.toggle('is-searching', !!q);
      topics.hidden = !!q || !pictures || !!listing;
      topics.replaceChildren();
      rows.replaceChildren();
      rows.scrollTop = 0;
      if (q) { search(q); return; }
      if (jumpFirst && pictures) {
        topics.hidden = true;
        const entries = listing ? pictures.sequence.pages : pictures.data.groups;
        const fragment = document.createDocumentFragment();
        entries.forEach((_, i) => fragment.append(listing ? pageRow(selected, i) : groupRow(selected, i)));
        rows.append(fragment);
        align();
      } else if (listing) {
        const fragment = document.createDocumentFragment();
        for (const c of listing) fragment.append(bookRow(selected, c, false));
        rows.append(fragment);
        align();
      } else if (pictures) {
        pictures.data.topics.forEach((name, i) => topics.append(button('topic', name, () => showTopic(i),
          h('span', null, pad(i)), name)));
        showTopic(positions.get(id) ?? 0);
      } else if (guessing) {
        rows.append(h('p', { class: 'pic-empty' }, '本章提供词卡精读。点击「进入精读」即可切换。'));
      } else {
        const frag = document.createDocumentFragment();
        words.forEach((w, i) => frag.append(wordRow(selected, i, false)));
        rows.append(frag);
      }
    }
    for (const list of [bookList, topics, rows]) {
      list.addEventListener('keydown', e => {
        if (e.isComposing) return;
        const item = e.target.closest('button');
        if (!item) return;
        const along = list === topics && getComputedStyle(topics).flexDirection === 'row';
        const prev = along ? 'ArrowLeft' : 'ArrowUp', next = along ? 'ArrowRight' : 'ArrowDown';
        if (![prev, next, 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const target = e.key === 'Home' ? list.firstElementChild : e.key === 'End' ? list.lastElementChild :
          e.key === prev ? item.previousElementSibling || input : item.nextElementSibling;
        target?.focus();
      });
    }
    render();
    document.body.append(dialog);
    const focusTarget = wide.matches || jumpFirst ? input : compact.matches ? switcher : bookList.children[selected.n];
    focusTarget.autofocus = true;
    dialog.showModal();
    compact.addEventListener('change', onResize);
    focusTarget.focus({ preventScroll: true });
    align();
    if (chaptersFirst && compact.matches) pickChapter(true);
    return dialog;
  }

  // Each reader owns its group order and assets. Never mix chapter-local group numbers.
  function library(data) {
    const { chapter } = data;
    const legacy = chapter === 'geography';
    const shared = data.bookCards === true;
    const prefix = legacy ? '' : chapter + '-';
    const version = shared ? '?v=56' : legacy ? '?v=47' : chapter === 'plants' ? '?v=51' : '?v=52';
    const strips = './illustrations/cards/' + (legacy ? '' : chapter + '/');
    const audioBase = './illustrations/' + chapter + '-audio/';
    const sequence = sequenceFor(data);
    const cardById = new Map(data.groups.flatMap(g => g.cards).filter(c => c.id).map(c => [c.id, c]));
    const cardCount = data.groups.reduce((n, g) => n + g.cards.length, 0);
    const groups = data?.groups || [];
    // The PDF's supplementary cards can have nonconsecutive image numbers.
    const artIndex = new Map(groups.flatMap(g => g.cards).map(c => c.art)
      .sort((a, b) => Number(a) - Number(b)).map((art, i) => [art, i]));
    const byWord = new Map();
    groups.forEach((g, i) => g.cards.forEach(c => { if (c.id) byWord.set(c.id, i); }));
    const source = c => './illustrations/' + chapter + '/' + c.art + '.webp';
    const web = location.protocol !== 'file:';
    const sheet = i => strips + pad(i) + '.webp' + version;
    // Do not register practice-only cards or example sentences in the learner's dictionary.
    const canHear = c => c && (word(c) || !c.id);
    const practiceClip = (c, example) => ({
      word: example ? c.sentence : c.w,
      audioUrl: audioBase + c.art + (example ? 's.mp3' : 'w.mp3')
    });
    // Read dictionary text on demand. Every picture is a dedicated local illustration.
    function prepareCard(c) {
      if (!shared || c.ready) return;
      const w = word(c);
      if (w) {
        c.pos ??= w.pos;
        c.pair ??= w.collocations[0][0];
        c.pairCN ??= w.collocations[0][1];
        c.sentence ??= w.exampleEn;
        c.zh ??= w.exampleZh;
        if (!c.short) {
          const topic = data.groups[sequence.original.get(c)];
          c.compare = topic.cards.filter(v => v !== c).map(v => [v.w, v.cn.split('；')[0]]);
          c.short = topic.hint;
        }
      }
      c.alt = c.cue;
      // Preserve the picture as the main clue. A short collocation with the answer masked is optional.
      const parts = c.pair.split(/([A-Za-zÀ-ž’'-]+)/);
      const target = c.w.toLowerCase();
      const masked = parts.map(s => s.toLowerCase() === target ? '____' : s).join('');
      const helpful = masked !== c.pair && masked.length < 42 && masked.replace(/_|^(an? |the |to )/g, '').trim().length > 1;
      c.question = c.cue + (helpful ? '\n' + masked : '');
      c.ready = true;
    }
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
    function warmPage(cards, priority) {
      if (shared) {
        for (const c of cards) warm(source(c), priority);
        return;
      }
      for (const i of new Set(cards.map(c => sequence.original.get(c)))) warm(sheet(i), priority);
    }
    function warmGroup(w, priority) {
      const i = byWord.get(w?.id);
      if (i === undefined) return;
      if (preferredOrder() === 'book' && sequence.pages) {
        warmPage(sequence.pages[sequence.location.get(cardById.get(w.id))].cards, priority);
      } else warmPage(groups[i].cards, priority);
    }
    function preview(element, offset, type, rows) {
      if (!web || offset < 0) return;
      element.classList.add('has-preview');
      element.style.setProperty('--preview-src', 'url("./illustrations/' + prefix + type + '-preview.webp' + version + '")');
      element.style.setProperty('--preview-pos', ((offset % 16) * 100 / 15) + '% ' + (Math.floor(offset / 16) * 100 / (rows - 1)) + '%');
      element.style.setProperty('--preview-size', '1600% ' + rows * 100 + '%');
    }
    function previewStudy(element, w) {
      if (!shared && web && w.chapter === data?.chapter) {
        preview(element, S.byChapter.get(w.chapter).indexOf(w), 'study', Math.ceil(byWord.size / 16));
      }
    }
    // At this point the user may still be waiting for the dictionary. Start the right
    // group from the deep link or saved position before the first card mounts.
    if (!shared && web && (!location.hash || location.hash.startsWith('#/study'))) {
      const params = new URLSearchParams(location.hash.split('?')[1] || '');
      const saved = S?.ls.get(S.POS_KEY, null);
      const id = params.get('w') || (params.has('c') ? null : saved?.id);
      const requested = params.get('c') || (id ? null : 'geography');
      const i = byWord.get(id) ?? ((!id && requested === chapter) ? 0 : -1);
      if (i >= 0 && !params.has('deck') && [null, 'illustrated', 'card'].includes(params.get('mode'))) {
        const direct = params.get('mode') === 'illustrated';
        if (sequence.pages && preferredOrder() === 'book') {
          const selected = cardById.get(id) || sequence.cards[0];
          warmPage(sequence.pages[sequence.location.get(selected)].cards, direct ? 'high' : 'low');
        } else warm(sheet(i), direct ? 'high' : 'low');
        warm('./illustrations/' + prefix + 'picture-preview.webp' + version);
      }
    }


    function create({ stage, h, icon, favButton, wordWidthEm, playWord, toast, swipe,
      openLightbox, openDetail, select, note, switchMode, selectChapter, initial, restoreArt }) {
      let order = sequence.pages ? preferredOrder() : 'group';
      let groups = order === 'book' ? sequence.pages : data.groups;
      const positionOf = c => order === 'book' ? sequence.location.get(c) : sequence.original.get(c);
      const unit = () => order === 'book' ? '页' : '组';
      let group = -1, active, guessing = !!initial?.guessing, unbind, picker, root, playlist, rowObserver;
      let firstCard = initial?.card;
      const wide = matchMedia('(min-width:961px)');
      let run = 0, playing = null, playingGroup = false, playingExample = false, aheadTimer;
      function prepareNext(index, direction) {
        clearTimeout(aheadTimer);
        if (!web || lightConnection() || document.hidden) return;
        aheadTimer = setTimeout(() => {
          if (group !== index || !root?.isConnected) return;
          const next = group + (direction === 'prev' ? -1 : 1);
          if (groups[next]) warmPage(groups[next].cards);
          const entry = word(active);
          if (entry?.imageUrl) warm(S.mediaUrl(entry.imageUrl));
        }, 100);
      }
      const nodes = new Map();
      const revealed = new Set();
      const masked = c => guessing && !revealed.has(c);
      const button = pictureButton(h);
      const action = (cls, label, fn, ...kids) => {
        const b = button(cls, label, fn, kids);
        b.dataset.sfx = 'none';
        return b;
      };

      function focusCard(c, passive = false) {
        if (!c || !nodes.has(c)) return;
        active = c;
        for (const [item, node] of nodes) node.classList.toggle('is-current', item === c);
        // Practice cards are located relative to a real dictionary entry, never added to SRS.
        const anchor = word(c) || groups[group].cards.map(word).find(Boolean);
        select(anchor, passive || !c.id || masked(c), c.id ? null : c.art);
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
          playlist.replaceChildren(icon(playingGroup ? 'stop' : 'play', 'sm'), playingGroup ? '停止' : order === 'book' ? '听本页' : '听这组');
          playlist.title = playlist.ariaLabel = playingGroup ? '停止播放' : '依次朗读本' + unit() + '单词';
        }
        const control = root?.querySelector('.pic-stop-group');
        if (control) {
          control.hidden = !playingGroup;
          root.querySelector('.pic-progress').hidden = playingGroup;
          if (playingGroup) {
            const batch = groups[group].cards.filter(canHear);
            const number = Math.max(1, batch.indexOf(playing || active) + 1);
            control.replaceChildren(icon('stop', 'sm'), '停止 ' + number + '/' + batch.length);
            control.setAttribute('aria-label', '停止本' + unit() + '播放，当前第 ' + number + ' 个，共 ' + batch.length + ' 个');
          }
        }
        for (const [c, node] of nodes) {
          const current = c === playing;
          const on = current && !playingExample;
          const line = node.querySelector('.pic-example-audio');
          if (line) {
            const reading = current && playingExample;
            line.setAttribute('aria-pressed', String(reading));
            const complete = guessing && hideAnswers(c.sentence) !== c.sentence;
            line.title = line.ariaLabel = reading ? '停止例句' : complete
              ? '朗读完整例句，包含待猜单词（合成语音）' : '朗读例句（合成语音）';
            line.replaceChildren(icon(reading ? 'stop' : 'speaker', 'sm'), reading ? '停止' : complete ? '听原句' : '听例句');
          }
          node.classList.toggle('is-playing', current);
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
        playingGroup = playingExample = false;
        syncPlayback();
      }
      async function listen(c, example = false) {
        const toggle = c ? playing === c && playingExample === example : playingGroup;
        stop();
        if (toggle) return;
        const batch = c ? [c] : groups[group].cards.filter(canHear);
        const token = run;
        playingGroup = !c;
        playingExample = example;
        for (const item of batch) {
          if (token !== run || !canHear(item)) return;
          playing = item;
          focusCard(item);
          if (!c) keepVisible(item);
          syncPlayback();
          const clip = example || !item.id || item.localVoice ? practiceClip(item, example) : word(item);
          const ok = await playWord(clip, false);
          if (token !== run) return;
          if (!ok) { toast(offline() ? '发音未缓存，请联网后播放' : '发音暂时无法播放，请再试一次'); break; }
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
      // One card's clue or example can contain the answer to another card.
      // Keep the original book content intact, including for the next visit.
      function hideAnswers(text) {
        if (!guessing || !text) return text;
        for (const other of groups[group].cards.filter(masked)) {
          const escaped = other.w.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&');
          text = text.replace(new RegExp('(^|[^a-zÀ-ž])' + escaped + '(?=$|[^a-zÀ-ž])', 'gi'), '$1____');
        }
        return text;
      }
      function clue(c) {
        const safe = hideAnswers(c.question);
        // A second blank would leave no way to tell which word is being asked for.
        return safe === c.question ? safe : safe.split('\n')[0];
      }
      function usage(c) {
        const remaining = guessing ? groups[group].cards.filter(masked).length : 0;
        const pending = c.compare && remaining > 0;
        return h('div', { class: 'pic-usage' },
          h('h4', null, '搭配'), h('p', { lang: 'en' }, hideAnswers(c.pair)), h('p', null, c.pairCN),
          h('h4', null, '例句'), h('p', { lang: 'en' }, hideAnswers(c.sentence)), h('p', null, c.zh),
          h('h4', null, c.compare ? '同组对照' : '记忆提示'),
          h('p', null, pending ? '再猜 ' + remaining + ' 张，查看对照。' : hideAnswers(c.short)),
          !pending && c.compare ? h('div', { class: 'pic-peers' }, c.compare.map(([label, cn]) =>
            h('span', null, h('b', { lang: 'en' }, label), cn))) : null);
      }
      function reveal(c) {
        revealed.add(c);
        const old = nodes.get(c);
        const hadFocus = old.contains(document.activeElement);
        const node = card(c);
        old.replaceWith(node);
        for (const [other, tile] of nodes) {
          if (other === c) continue;
          if (masked(other)) tile.querySelector('.pic-question p').textContent = clue(other);
          else {
            const previous = tile.querySelector('.pic-usage');
            const scroll = previous.scrollTop;
            const next = usage(other);
            previous.replaceWith(next);
            next.scrollTop = scroll;
          }
        }
        focusCard(c);
        if (singleColumn()) keepVisible(c);
        syncPlayback();
        if (hadFocus) node.querySelector('.pic-art').focus({ preventScroll: true });
        S.sfx('flip');
      }

      function head(c) {
        const label = canHear(c)
          ? action('name', '播放 ' + c.w + ' 的发音', () => listen(c), c.w)
          : h('span', { class: 'pic-name' }, c.w);
        label.setAttribute('lang', 'en');
        // Measure each headword, not its length. This keeps the picture and the card size invariant.
        label.style.setProperty('--pic-em', Math.max(1, wordWidthEm(c.w) + .16).toFixed(3));
        return h('div', { class: 'pic-head' }, label, canHear(c)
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
        openLightbox(entry, { pureImage: masked(c), picture: masked(c) ? { ...c, question: clue(c) } : c,
          preview: thumb?.naturalWidth > thumb?.naturalHeight ? thumb : null });
      }

      function card(c) {
        prepareCard(c);
        const w = word(c), hidden = masked(c);
        const alt = hidden ? '猜词配图' : c.alt;
        const index = group;
        const entries = groups[index].cards;
        // Compact images are strips in their original semantic order, even on a numbered page.
        const stripIndex = sequence.original.get(c);
        const stripCards = data.groups[stripIndex].cards;
        const x = stripCards.indexOf(c) * 100 / Math.max(1, stripCards.length - 1);
        const img = h('img', { alt, width: 448, height: 448, draggable: 'false',
          decoding: 'async', fetchpriority: 'high' });
        const open = action('art', hidden ? '显示答案' : '翻看 ' + c.w + ' 的搭配和例句', () => flip(c), img);
        const art = h('div', { class: 'pic-art-wrap' }, open,
          h('span', { class: 'pic-sequence', 'aria-hidden': 'true' }, order === 'book' ? bookLabel(c) : (entries.indexOf(c) + 1) + ' / ' + entries.length),
          button('zoom', '放大配图', () => zoom(c), icon('zoom', 'sm')));
        function loadPicture() {
          // Each cell is a square. The browser fetches and decodes this strip once for the whole group.
          let compact = web && !shared;
          if (compact) {
            img.style.objectFit = 'cover';
            img.style.objectPosition = x + '% center';
            preview(open, artIndex.get(c.art), 'picture', Math.ceil(cardCount / 16));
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
            open.classList.remove('has-preview');
            const retry = retryPicture(h, icon, () => {
              open.append(img);
              loadPicture();
            });
            art.append(retry);
          };
          img.src = compact ? sheet(stripIndex) : source(c);
        }
        loadPicture();
        const fullIpa = c.ipa || w?.ipa;
        const ipa = fullIpa.split(' · ')[0].replace(/^(?:[a-z]+\.(?:\/[a-z]+\.)*)\s+/, '');
        const face = hidden
          ? h('div', { class: 'pic-question' },
              h('p', null, clue(c)), action('reveal', '显示答案', () => reveal(c), icon('eye'), '显示答案'),
              canHear(c) ? action('sound', '听发音', () => listen(c), icon('speaker', 'sm')) : null)
          : h('div', { class: 'pic-caption' },
              head(c),
              h('div', { class: 'pic-phonetic', lang: 'en', title: fullIpa }, ipa),
              h('div', { class: 'pic-definition' },
                h('i', { lang: 'en' }, c.pos), h('b', { class: c.cn.length > 6 ? 'pic-long-gloss' : null }, c.cn), w ? makeFav(c) : h('small', { class: 'pic-extra', title: '补充卡仅供对照学习，不计入复习进度' }, '补充')),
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
            if (e.key === 'Escape') {
              if (playing || playingGroup) return;
            } else if (e.target !== e.currentTarget || !['Enter', ' '].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat) flip(c, false);
          } }, head(c),
          usage(c),
          h('div', { class: 'pic-back-actions' },
            action('return', '翻回图片', () => flip(c, false), icon('loop', 'sm'), '翻回'),
            action('example-audio', '朗读例句（合成语音）', () => listen(c, true), icon('speaker', 'sm'), '听例句'),
            w ? button('detail', '打开词间词条', () => details(c), '词条', icon('right', 'sm')) : h('small', { class: 'pic-extra' }, '补充')));
        const n = h('article', { class: 'pic-card', 'data-art': c.art, 'aria-label': hidden ? '待揭晓的词卡' : c.w },
          h('div', { class: 'pic-rotate' }, h('section', { class: 'pic-front' }, art, face), back));
        nodes.set(c, n);
        return n;
      }

      function changeOrder(next) {
        if (next === order || !sequence.pages) return;
        const target = active;
        const restore = root.querySelector('.pic-order')?.contains(document.activeElement);
        stop();
        clearTimeout(settleTimer);
        clearTimeout(rowTimer);
        clearTimeout(aheadTimer);
        order = next;
        groups = order === 'book' ? sequence.pages : data.groups;
        group = -1;
        firstCard = target;
        const anchor = word(target) || groups[positionOf(target)].cards.map(word).find(Boolean);
        draw(anchor);
        focusCard(target, true);
        if (restore) root.querySelector('.pic-order [aria-pressed=true]')?.focus({ preventScroll: true });
        if (target === groups[group].cards[0]) {
          stage.scrollTop = 0;
          if (!picker?.open) window.scrollTo({ top: 0, behavior: 'instant' });
        }
      }

      function directory(chaptersFirst = false, jumpFirst = false) {
        if (picker?.open) return;
        stop();
        const dialog = picker = openDirectory({
          h, icon, chapter, group: sequence.original.get(active), guessing, selectChapter, currentCard: active,
          initialOrder: order, onOrder: changeOrder, chaptersFirst: chaptersFirst === true, jumpFirst,
          openGroup(i, match) {
            const target = match || data.groups[i].cards.find(word);
            const page = positionOf(target);
            if (group !== page) goTo(page, target);
            else { focusCard(target); keepVisible(target); }
          }
        });
        dialog.addEventListener('close', () => {
          if (picker !== dialog) return;
          picker = null;
          if (active) keepVisible(active);
        }, { once: true });
      }

      // At the edge of a numbered chapter the same controls continue through the book.
      function neighbour(delta) {
        if (order !== 'book') return null;
        const index = S.chapters.findIndex(ch => ch.id === chapter);
        const next = S.chapters[index + delta];
        const library = chapters.get(next?.id);
        if (!library?.sequence.pages) return null;
        const cards = library.sequence.pages.at(delta > 0 ? 0 : -1).cards;
        const card = cards.at(delta > 0 ? 0 : -1), anchor = word(card) || cards.map(word).find(Boolean);
        const position = S.byChapter.get(next.id).indexOf(anchor);
        return position < 0 ? null : { next, position, card };
      }
      function goTo(i, focus) {
        if (!groups[i]) {
          const dest = neighbour(i < 0 ? -1 : 1);
          if (dest) {
            stop();
            S.sfx('flip');
            selectChapter(dest.next.id, dest.position, { card: dest.card, guessing });
          }
          return;
        }
        const dir = i > group ? 'next' : 'prev';
        const from = document.activeElement?.closest?.('.pic-pager button')?.className;
        const target = focus || (order === 'book' ? groups[i].cards[0] : groups[i].cards.find(word));
        stop();
        S.sfx('flip');
        const anchor = word(target) || groups[i].cards.map(word).find(Boolean);
        firstCard = target;
        draw(anchor, dir);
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
        const i = positionOf(cardById.get(w?.id));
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
        firstCard = current;
        draw(word(current) || groups[group].cards.map(word).find(Boolean));
        focusCard(current);
        root.querySelector('.pic-guess').focus({ preventScroll: true });
      }
      function pager() {
        const back = group === 0 && neighbour(-1);
        const ahead = group === groups.length - 1 && neighbour(1);
        const prevLabel = back ? '上一章 · ' + back.next.name : '上一' + unit();
        const nextLabel = ahead ? '下一章 · ' + ahead.next.name : '下一' + unit();
        const prev = button('prev', prevLabel + '（←）', () => goTo(group - 1),
          h('span', null, icon('left')), h('b', null, order === 'book' ? prevLabel : groups[group - 1]?.name || prevLabel));
        const next = button('next', nextLabel + '（→）', () => goTo(group + 1),
          h('b', null, order === 'book' ? nextLabel : groups[group + 1]?.name || nextLabel), h('span', null, icon('right')));
        if (back) prev.dataset.chapter = back.next.id;
        if (ahead) next.dataset.chapter = ahead.next.id;
        prev.disabled = group === 0 && !back;
        next.disabled = group === groups.length - 1 && !ahead;
        prev.dataset.sfx = next.dataset.sfx = 'none';
        const index = button('progress', '跳到指定' + unit() + '，当前第 ' + (group + 1) + ' ' + unit() + '，共 ' + groups.length + ' ' + unit(),
          () => directory(false, true), icon('search', 'sm'),
          h('span', null, '第 ', h('b', null, pad(group)), ' / ' + groups.length + ' ' + unit()),
          h('progress', { value: group + 1, max: groups.length, 'aria-label': order === 'book' ? '当前页' : '当前分组' }));
        index.setAttribute('aria-haspopup', 'dialog');
        const halt = action('stop-group', '停止本' + unit() + '播放', () => {
          stop();
          index.focus({ preventScroll: true });
        });
        halt.hidden = true;
        const rowJump = button('row-jump', '查看下一排词卡', () => moveRow(rowJump.hasAttribute('data-up')));
        rowJump.hidden = true;
        return h('nav', { class: 'pic-pager', 'aria-label': order === 'book' ? '翻页' : '切换词组' }, prev,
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
        const normal = cardById.get(w?.id);
        if (restoreArt && !firstCard) {
          const extra = data.groups.flatMap(g => g.cards).find(c => !c.id && c.art === restoreArt);
          // The saved card belongs to this chapter. Its dictionary anchor can be on
          // a different page after switching between topic order and printed order.
          if (extra) firstCard = extra;
        }
        restoreArt = null;
        const idx = positionOf(firstCard || normal) ?? 0;
        if (idx === group && root?.isConnected && !dir && root.classList.contains('is-guessing') === guessing) {
          refreshFavorites();
          return;
        }
        if (idx !== group) revealed.clear();
        unbind?.();
        nodes.clear();
        group = idx;
        const g = groups[group];
        const fromIndex = firstCard && g.cards.includes(firstCard);
        active = fromIndex ? firstCard : g.cards.find(c => c.id === w?.id) || g.cards.find(word);
        firstCard = null;
        const topic = order === 'book' ? '目录' : data.topics[g.topic];
        const chapter = button('directory', order === 'book' ? '按词号浏览本章' : '浏览本章主题和词组', directory,
          icon('list', 'sm'), h('span', { class: 'pic-section-name' }, topic),
          h('span', { class: 'pic-short-name' }, order === 'book' ? '目录' : g.name), icon('down', 'sm'));
        chapter.setAttribute('aria-haspopup', 'dialog');
        chapter.title = (order === 'book' ? '原书顺序' : topic) + ' · ' + g.name + (order === 'book' ? ' · 按词号浏览' : ' · 选择主题');
        const browse = h('div', { class: 'pic-browse' }, chapter, sequence.pages ? orderPicker(h, order, changeOrder) : null);
        const guessLabel = guessing ? '退出猜词' : '看图猜词';
        const guess = button('guess', guessLabel + '（H）', toggleGuess, icon(guessing ? 'eye-off' : 'eye', 'sm'),
          h('span', { class: 'pic-guess-label' }, guessLabel),
          h('span', { class: 'pic-guess-mini' }, guessing ? '看词' : '猜词'));
        guess.setAttribute('aria-pressed', String(guessing));
        playlist = action('listen', order === 'book' ? '听本页' : '听这组', () => listen(), icon('play', 'sm'), order === 'book' ? '听本页' : '听这组');
        const grid = h('div', { class: 'pic-grid', 'data-count': g.cards.length }, g.cards.map(card));
        nodes.get(active)?.classList.add('is-current');
        root = h('section', { class: 'pic-page' + (guessing ? ' is-guessing' : ''), 'data-group': idx + 1, 'data-order': order, 'aria-labelledby': 'pic-title' },
          h('header', { class: 'pic-header' }, browse,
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
        if ((!dir || fromIndex) && active !== g.cards[0]) {
          const currentRoot = root;
          // Scroll the mounted grid before the first paint on short desktops.
          // Check once more after layout for a just-mounted or resized study page.
          if (wide.matches && grid.isConnected && grid.scrollHeight > grid.clientHeight + 8) keepVisible(active);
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
        else if (k === ' ') canHear(active) ? listen(active) : toast('这张补充卡暂无词间录音');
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
      return { chapter, draw, key, stop, leave, jump, directory, followVisible, refreshFavorites, get guessing() { return guessing; },
        get supplement() { return active && !active.id ? active.art : null; },
        canCount: w => active?.id === w.id && !masked(active) && !playingGroup };
    }
    return { data, version, sequence, create, warmGroup, previewStudy,
      pictureFor(id) {
        const card = cardById.get(id);
        return card ? source(card) : '';
      },
      get firstId() {
        const start = preferredOrder() === 'book' && sequence.cards ? sequence.cards : groups[0].cards;
        return start.find(c => c.id)?.id;
      }
    };
  }

  const chapters = new Map();
  for (const data of [window.CijianIllustratedData, window.CijianIllustratedPlants, window.CijianIllustratedAnimals, window.CijianIllustratedSpace,
    ...(window.CijianIllustratedBook || [])]) {
    if (data?.groups?.length) chapters.set(data.chapter, library(data));
  }
  // Printed numbers differ from audio IDs. Some numbered entries are
  // pictures without a dictionary record, including alternate senses.
  const printed = new Map(), extras = new Map();
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\da-z]/g, '');
  function findPrinted(query) {
    const q = String(query || '').normalize('NFKC').trim();
    if (!q) return null;
    const m = q.match(/^(?:no\.?|#|第)?\s*0*(\d{1,4})(\.5|附)?\s*(?:词|号)?$/i);
    if (!m && !/^[a-zÀ-ž]/i.test(q)) return null;
    if (!printed.size) {
      for (const { data, sequence } of chapters.values()) {
        for (const c of sequence.cards) {
          const n = c.bookNo ?? c.afterNo + .5;
          printed.set(n, c);
          if (!c.id) {
            const group = data.groups[sequence.original.get(c)];
            const anchor = group.cards.find(x => x.id) || sequence.cards.find(x => x.id);
            const href = '#/study?w=' + encodeURIComponent(anchor.id) + '&mode=illustrated&pic=' + encodeURIComponent(c.art);
            extras.set(plain(c.w), { c, href });
          }
        }
      }
    }
    const c = m ? printed.get(Number(m[1]) + (m[2] ? .5 : 0)) : extras.get(plain(q))?.c;
    if (!c) return null;
    return { c, id: c.id, number: !!m, label: bookLabel(c),
      href: c.id ? '#/study?w=' + encodeURIComponent(c.id) + '&mode=illustrated' : extras.get(plain(c.w)).href };
  }
  window.CijianIllustrated = {
    openDirectory, findPrinted, retryPicture,
    hasChapter: chapter => chapters.has(chapter),
    pictureFor: w => chapters.get(w?.chapter)?.pictureFor(w.id),
    supplementFor: (w, art) => art ? chapters.get(w?.chapter)?.sequence.cards
      .find(c => !c.id && String(c.art) === String(art)) : null,
    firstId: chapter => chapters.get(chapter)?.firstId,
    create: options => chapters.get(options.chapter).create(options),
    warmGroup: (w, priority) => chapters.get(w?.chapter)?.warmGroup(w, priority),
    previewStudy: (element, w) => chapters.get(w?.chapter)?.previewStudy(element, w)
  };
})();

