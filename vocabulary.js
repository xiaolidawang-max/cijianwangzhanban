(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const dataset = window.CIJIAN_VOCABULARY;
  const directory = byId('chapter-directory');
  const directoryList = byId('chapter-list');
  const directoryToggle = byId('toggle-directory');
  const narrowScreen = window.matchMedia('(max-width: 979px)');
  const search = byId('search');
  const scopeChapterBtn = byId('scope-chapter');
  const scopeAllBtn = byId('scope-all');
  const scopeFavBtn = byId('scope-favorites');
  let searchScope = 'chapter';
  let allLimit = 200;
  const ALL_PAGE_STEP = 200;

  const notesStore = window.CijianNotesStore;
  const meaningsStore = window.CijianSimpleMeaningsStore;
  const zhAudio = window.CijianChineseAudio ? window.CijianChineseAudio.create({ endpoint: '' }) : null;
  const FAVORITES_KEY = 'wordspace.favorites.v1';
  // Match the main reader's deletion markers. A removed bundled note or
  // definition otherwise reappears as soon as its custom override is gone.
  const CLEARED_NOTES = 'cijian.app.cleared-notes.v1';
  const RESET_SENSES = 'cijian.app.reset-senses.v1';
  const bundledEdit = id => window.CIJIAN_PERSONAL_EDITS?.[id] ?? dataset?.edits?.[id];

  function readIds(key) {
    try {
      const list = JSON.parse(localStorage.getItem(key));
      return new Set(Array.isArray(list) ? list : []);
    } catch { return new Set(); }
  }

  let clearedNotes = readIds(CLEARED_NOTES);
  let resetSenses = readIds(RESET_SENSES);

  function setResetMarker(key, id, reset) {
    const datesKey = key.replace('.v1', '-at.v1');
    const ids = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    if (!reset && !ids.has(id)) return ids;
    const dates = JSON.parse(localStorage.getItem(datesKey) || '{}');
    if (reset) {
      ids.add(id);
      dates[id] = new Date().toISOString();
    } else {
      ids.delete(id);
      delete dates[id];
    }
    localStorage.setItem(key, JSON.stringify([...ids]));
    localStorage.setItem(datesKey, JSON.stringify(dates));
    return ids;
  }

  const wordImages = new Map();
  if (dataset?.images && typeof dataset.images === 'object') {
    for (const [id, rel] of Object.entries(dataset.images)) {
      if (id && typeof rel === 'string' && rel) wordImages.set(id, rel);
    }
  } else if (window.location.protocol !== 'file:') {
    fetch('./v30/course.json?v=38')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        for (const w of data?.course?.words || []) {
          if (w?.id && w.imageUrl) {
            wordImages.set(w.id, './v30/' + w.imageUrl.replace(/^\//, ''));
          }
        }
        if (detailDialog?.open && detailEntry && !cancelDetailEditor) updateDetailArt(detailEntry);
      })
      .catch(() => {});
  }


  const words = byId('words');
  const chapterButton = byId('play-chapter');
  const bilingualButton = byId('toggle-bilingual');
  const chapterRateButton = byId('chapter-rate');
  const printButton = byId('print-chapter');
  const status = byId('audio-status');
  const tableScroller = document.querySelector('.table-scroller');
  const loadMoreWrap = byId('load-more-wrap');
  const loadMoreBtn = byId('load-more');
  const loadAllBtn = byId('load-all');
  const editDialog = byId('word-editor');
  const detailDialog = byId('word-detail');
  const detailAudio = byId('detail-audio');
  const detailBody = detailDialog.querySelector('.detail-body');
  const detailActions = detailDialog.querySelector('.detail-actions');
  const detailActionButtons = Array.from(detailActions.querySelectorAll('button'));
  const hideDetailWord = byId('hide-detail-word');
  const hideDetailMeaning = byId('hide-detail-meaning');
  const autoplay = byId('detail-autoplay');
  const detailBilingual = byId('detail-bilingual');
  const repeatInput = byId('detail-repeat');
  const rateInput = byId('detail-rate');
  const pencilTemplate = byId('cell-edit-button');
  const hoverless = window.matchMedia('(hover: none)');
  const printDialog = byId('print-studio');

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  if (!dataset?.chapters?.length || !dataset.words?.length) {
    const empty = node('td', 'empty', '词库未能载入，请刷新页面。');
    empty.colSpan = 5;
    const row = node('tr');
    row.append(empty);
    words.append(row);
    return;
  }

  const storageKey = 'cijian-vocabulary-chapter';
  const playbackKey = 'cijian-vocabulary-detail-playback';
  const pageParameters = new URLSearchParams(window.location.search);
  const viewKey = history.state?.vocabularyViewKey || 'cijian-vocabulary-view:' + Date.now() + '-' + Math.random();
  if (!history.state?.vocabularyViewKey) history.replaceState({ ...history.state, vocabularyViewKey: viewKey }, '');
  let savedView;
  try {
    savedView = JSON.parse(sessionStorage.getItem(viewKey));
  } catch {
    // View restoration still works without session storage.
  }

  const playback = { auto: false, repeat: 1, rate: 1, bilingual: false };
  const RATE_CYCLE = [0.8, 1.0, 1.2, 1.5];
  const noteKey = id => 'cijian-vocabulary-note:' + id;
  const sensesKey = id => 'cijian-vocabulary-senses:' + id;
  const audio = new Audio();
  audio.preload = 'none';

  const chapterWords = new Map(dataset.chapters.map(entry => [entry.id, []]));
  const chapterItems = new Map();
  const rowAudio = new Map();
  const hiddenFields = { word: false, meaning: false, note: false };
  const noteGuard = () => hiddenFields.word || hiddenFields.meaning;
  let detailMeaningPreference = false;
  const columnToggles = [
    { field: 'word', label: '英文单词', button: byId('toggle-word-column'), selector: '.headword', redraw: renderWord },
    { field: 'meaning', label: '中文意思', button: byId('toggle-meaning-column'), selector: '.sense-cell', redraw: renderSenses },
    { field: 'note', label: '笔记', button: byId('toggle-note-column'), selector: '.note', redraw: renderNote }
  ];
  const mobileMaskButtons = Array.from(document.querySelectorAll('.mmb-btn[data-proxy-toggle]'));

  let visible = [];
  let current = null;
  let currentPhase = null; // 'en' | 'zh'
  let sequence = null;
  let detailReading = null;
  let playGeneration = 0;
  let phaseTimer = null;
  let detailEntry = null;
  let detailEntries = [];
  let detailOriginId = null;
  let detailScroll = null;
  let cancelDetailEditor = null;
  let draftChanged = null;
  let savingDraft = false;
  let activeChapter = dataset.chapters[0].id;
  let desktopDirectoryOpen = true;
  let mobileDirectoryOpen = pageParameters.get('view') === 'chapters';

  const allEntries = [];
  const searchIndex = new Map();
  let query = '';
  const chapterMeta = new Map();
  for (const [index, entry] of dataset.chapters.entries()) {
    chapterMeta.set(entry.id, {
      code: String(index + 1).padStart(2, '0'),
      name: entry.name || ('Chapter ' + (index + 1)),
      subtitle: entry.en || ''
    });
  }
  for (const entry of dataset.words) {
    const entries = chapterWords.get(entry.chapter);
    if (!entries) continue;
    const item = { ...entry, number: entries.length + 1 };
    entries.push(item);
    allEntries.push(item);
  }

  byId('site-total').textContent = dataset.chapters.length + ' 章 · '
    + dataset.words.length.toLocaleString('zh-CN') + ' 词';
  byId('directory-total').textContent = dataset.chapters.length + ' 章';

  const linkedChapter = savedView?.chapter || pageParameters.get('chapter');
  if (chapterWords.has(linkedChapter)) {
    activeChapter = linkedChapter;
  } else {
    try {
      const lastChapter = localStorage.getItem(storageKey);
      if (chapterWords.has(lastChapter)) activeChapter = lastChapter;
    } catch {
      // Chapter selection still works when storage is unavailable.
    }
  }

  if (savedView?.chapter === activeChapter) {
    search.value = savedView.search || '';
    if (['all', 'favorites'].includes(savedView.searchScope)) searchScope = savedView.searchScope;
    if (Number.isInteger(savedView.allLimit)) {
      allLimit = Math.max(ALL_PAGE_STEP, Math.min(savedView.allLimit, allEntries.length));
    }
    for (const field of Object.keys(hiddenFields)) hiddenFields[field] = savedView.hiddenFields?.[field] === true;
    desktopDirectoryOpen = savedView.desktopDirectoryOpen ?? desktopDirectoryOpen;
    mobileDirectoryOpen = savedView.mobileDirectoryOpen ?? mobileDirectoryOpen;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(playbackKey));
    playback.auto = saved?.auto === true;
    playback.bilingual = saved?.bilingual === true;
    if (Number.isSafeInteger(saved?.repeat) && saved.repeat > 0) playback.repeat = Math.min(5, saved.repeat);
    if (Number.isFinite(saved?.rate) && saved.rate >= Number(rateInput.min) && saved.rate <= Number(rateInput.max)) {
      playback.rate = saved.rate;
    }
  } catch {
    // Default playback settings remain available without storage.
  }

  autoplay.checked = playback.auto;
  if (detailBilingual) detailBilingual.checked = playback.bilingual;
  repeatInput.value = String(playback.repeat);
  rateInput.value = String(playback.rate);
  syncBilingualUI();
  updatePlaybackRate();

  for (const [index, entry] of dataset.chapters.entries()) {
    const button = node('button', 'chapter-item');
    button.type = 'button';
    const num = node('span', 'chapter-num', String(index + 1).padStart(2, '0'));
    const label = node('span', 'chapter-name', entry.name || ('Chapter ' + (index + 1)));
    button.append(num, label, node('span', 'chapter-word-count', String(chapterWords.get(entry.id).length)));
    button.addEventListener('click', () => selectChapter(entry.id));
    chapterItems.set(entry.id, button);
    directoryList.append(button);
  }
  chapterItems.get(activeChapter).setAttribute('aria-current', 'true');

  const normalize = value => String(value || '').normalize('NFKC').trim().replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ').toLowerCase();
  const wordLabel = entry => hiddenFields.word
    ? '第 ' + entry.number + ' 词'
    : entry.word;

  function syncBilingualUI() {
    if (bilingualButton) {
      bilingualButton.setAttribute('aria-pressed', String(playback.bilingual));
      bilingualButton.setAttribute('aria-label', '中英双语朗读');
      bilingualButton.title = playback.bilingual
        ? '已开启中英双语朗读（点击切回仅英文）'
        : '点击开启中英双语朗读（英语后自动播报中文释义）';
    }
    if (detailBilingual) detailBilingual.checked = playback.bilingual;
  }

  function setBilingual(enabled) {
    playback.bilingual = Boolean(enabled);
    syncBilingualUI();
    storePlayback();
  }

  function setRowAudio(entry, playing) {
    if (detailEntry?.id === entry.id) {
      detailAudio.setAttribute('aria-pressed', String(playing));
      const label = hideDetailWord.checked ? '当前单词' : entry.word;
      detailAudio.setAttribute('aria-label', (playing ? '停止 ' : '播放 ') + label + ' 的读音');
    }
    const button = rowAudio.get(entry.id);
    if (!button) return;
    const tr = button.closest('tr');
    if (tr) tr.classList.toggle('playing', playing);
    button.setAttribute('aria-pressed', String(playing));
    button.setAttribute('aria-label', (playing ? '停止 ' : '播放 ') + wordLabel(entry) + ' 的读音');
  }

  function chapterPlayIdleLabel() {
    if (normalize(search.value)) return '朗读结果';
    if (searchScope === 'favorites') return '朗读收藏';
    if (searchScope === 'all') return '朗读列表';
    return '全章朗读';
  }

  function setChapterPlaying(playing) {
    chapterButton.setAttribute('aria-pressed', String(playing));
    chapterButton.querySelector('use').setAttribute('href', playing ? '#icon-stop' : '#icon-play');
    chapterButton.lastElementChild.textContent = playing ? '停止朗读' : chapterPlayIdleLabel();
  }

  function clearPhaseTimer() {
    if (phaseTimer != null) {
      clearTimeout(phaseTimer);
      phaseTimer = null;
    }
  }

  function cancelSpeechSynthesis() {
    try {
      if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }

  function stopAudio() {
    playGeneration += 1;
    clearPhaseTimer();
    cancelSpeechSynthesis();
    audio.pause();
    if (current) setRowAudio(current, false);
    current = null;
    currentPhase = null;
    sequence = null;
    detailReading = null;
    setChapterPlaying(false);
  }

  function audioFailure(generation) {
    if (generation !== playGeneration) return;
    if (currentPhase === 'zh' && current) {
      // Fall back silently to Web Speech or continue sequence instead of aborting playback
      const fallbackText = spokenZhCandidates(current)[0];
      if (fallbackText) {
        speakZhFallback(fallbackText, generation, () => advanceAfterWord(generation));
      } else {
        advanceAfterWord(generation);
      }
      return;
    }
    stopAudio();
    status.classList.remove('sr-only');
    status.textContent = '这条音频未能播放，请重试。';
    if (detailDialog.open) byId('detail-audio-status').textContent = status.textContent;
  }

  function spokenZhCandidates(entry) {
    const list = [];
    const senses = getSenses(entry);
    const fullJoined = senses.map(s => (s.meaning || '').trim()).filter(Boolean).join('；');
    if (fullJoined) list.push(fullJoined);
    const first = (senses[0]?.meaning || '').trim();
    if (first && !list.includes(first)) list.push(first);
    const revGroups = window.cijianChapterReview?.[entry.id]?.groups;
    if (Array.isArray(revGroups) && revGroups.length) {
      const g0 = (revGroups[0]?.glosses || []).join('；').trim();
      if (g0 && !list.includes(g0)) list.push(g0);
    }
    return list;
  }

  async function resolveChineseUrl(entry) {
    if (!zhAudio || !zhAudio.hasChinese(entry)) return null;
    const candidates = spokenZhCandidates(entry);
    for (const text of candidates) {
      try {
        const url = await zhAudio.prepare(entry, text);
        if (url) return url;
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  function speakZhFallback(text, generation, onDone) {
    if (generation !== playGeneration) return;
    if (!text || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance !== 'function') {
      phaseTimer = setTimeout(() => {
        if (generation === playGeneration) onDone();
      }, 140);
      return;
    }
    try {
      cancelSpeechSynthesis();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = Math.min(1.8, Math.max(0.65, playback.rate));
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (generation === playGeneration) onDone();
      };
      utter.onend = done;
      utter.onerror = done;
      window.speechSynthesis.speak(utter);
      // Safety guard in case browser suppresses speechSynthesis events
      phaseTimer = setTimeout(done, Math.max(2500, text.length * 420));
    } catch {
      phaseTimer = setTimeout(() => {
        if (generation === playGeneration) onDone();
      }, 140);
    }
  }

  function scrollRowIntoViewIfSequence(entry) {
    if (!sequence) return;
    const tr = rowAudio.get(entry.id)?.closest('tr');
    if (!tr) return;
    try {
      tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch {}
  }

  function playEnglish(entry, generation) {
    if (generation !== playGeneration) return;
    if (current && current.id !== entry.id) setRowAudio(current, false);
    current = entry;
    currentPhase = 'en';
    setRowAudio(entry, true);
    scrollRowIntoViewIfSequence(entry);
    status.classList.add('sr-only');
    status.textContent = '正在播放' + wordLabel(entry);
    byId('detail-audio-status').textContent = '';

    if (playback.bilingual && sequence && zhAudio) {
      zhAudio.warm(sequence.entries, sequence.index, e => spokenZhCandidates(e)[0] || '');
    }

    const src = (zhAudio && zhAudio.englishUrl({ id: entry.id, audioUrl: entry.audio })) || entry.audio;
    audio.src = src;
    audio.playbackRate = playback.rate;
    audio.play().catch(() => audioFailure(generation));
  }

  async function playChinesePhase(entry, generation) {
    if (generation !== playGeneration) return;
    currentPhase = 'zh';
    const zhUrl = await resolveChineseUrl(entry);
    if (generation !== playGeneration) return;
    if (zhUrl) {
      audio.src = zhUrl;
      audio.playbackRate = Math.min(1.5, Math.max(0.75, playback.rate));
      audio.play().catch(() => audioFailure(generation));
      return;
    }
    const text = spokenZhCandidates(entry)[0];
    if (text) {
      speakZhFallback(text, generation, () => advanceAfterWord(generation));
    } else {
      advanceAfterWord(generation);
    }
  }

  function advanceAfterWord(generation) {
    if (generation !== playGeneration) return;
    clearPhaseTimer();
    if (detailReading && detailReading.started < playback.repeat && current) {
      detailReading.started += 1;
      const entry = current;
      phaseTimer = setTimeout(() => playEnglish(entry, generation), 260);
      return;
    }
    if (sequence) {
      const next = sequence.entries[++sequence.index];
      if (next) {
        phaseTimer = setTimeout(() => playEnglish(next, generation), playback.bilingual ? 360 : 240);
        return;
      }
    }
    stopAudio();
    status.textContent = '朗读结束';
  }

  function play(entry) {
    const generation = ++playGeneration;
    clearPhaseTimer();
    cancelSpeechSynthesis();
    playEnglish(entry, generation);
  }

  function toggleAudio(entry) {
    const wasPlaying = current?.id === entry.id;
    stopAudio();
    if (!wasPlaying) play(entry);
  }

  function playDetailWord() {
    detailReading = { started: 1 };
    play(detailEntry);
  }

  function storePlayback() {
    try {
      localStorage.setItem(playbackKey, JSON.stringify(playback));
    } catch {
      // Playback controls still work for the current session.
    }
  }

  function updatePlaybackRate() {
    const val = Number(rateInput.value);
    if (Number.isFinite(val) && val > 0) playback.rate = val;
    const label = playback.rate.toFixed(1) + '×';
    byId('detail-rate-value').textContent = label;
    if (chapterRateButton) {
      chapterRateButton.textContent = label;
      chapterRateButton.setAttribute('aria-label', '当前朗读语速 ' + label + '，点击切换');
    }
    if (current) {
      audio.playbackRate = currentPhase === 'zh'
        ? Math.min(1.5, Math.max(0.75, playback.rate))
        : playback.rate;
    }
  }

  audio.addEventListener('ended', () => {
    if (!audio.ended || !current) return;
    const generation = playGeneration;
    const entry = current;
    if (currentPhase === 'en' && playback.bilingual) {
      clearPhaseTimer();
      phaseTimer = setTimeout(() => playChinesePhase(entry, generation), 180);
      return;
    }
    advanceAfterWord(generation);
  });

  chapterButton.addEventListener('click', () => {
    const wasPlaying = Boolean(sequence);
    stopAudio();
    const entries = visible.length ? [...visible] : [];
    if (wasPlaying || !entries.length) return;
    sequence = { entries, index: 0 };
    setChapterPlaying(true);
    play(entries[0]);
  });

  bilingualButton?.addEventListener('click', () => setBilingual(!playback.bilingual));
  detailBilingual?.addEventListener('change', () => setBilingual(detailBilingual.checked));

  chapterRateButton?.addEventListener('click', () => {
    const idx = RATE_CYCLE.findIndex(r => Math.abs(r - playback.rate) < 0.05);
    const nextRate = RATE_CYCLE[(idx + 1) % RATE_CYCLE.length];
    rateInput.value = String(nextRate);
    updatePlaybackRate();
    storePlayback();
  });

  function getSenses(entry) {
    try {
      const unifiedGroups = meaningsStore?.getGroups(entry);
      if (Array.isArray(unifiedGroups) && unifiedGroups.length) {
        return unifiedGroups.map(g => ({ pos: g.pos || '', meaning: g.text || '' })).filter(s => s.meaning);
      }
      const unifiedText = meaningsStore?.get(entry);
      if (typeof unifiedText === 'string' && unifiedText.trim()) {
        return [{ pos: entry.senses?.[0]?.pos || '', meaning: unifiedText.trim() }];
      }
    } catch {
      // Fall back to local vocabulary edits or defaults.
    }
    try {
      const saved = JSON.parse(localStorage.getItem(sensesKey(entry.id)));
      if (Array.isArray(saved) && saved.length && saved.every(sense => typeof sense?.pos === 'string' && typeof sense.meaning === 'string')) {
        return saved;
      }
    } catch {
      // Use book definitions if saved edits cannot be read.
    }
    if (!resetSenses.has(entry.id) && bundledEdit(entry.id)?.senses) return bundledEdit(entry.id).senses;
    return entry.senses ?? [];
  }

  function mayDiscardDraft() {
    return !savingDraft && (!draftChanged?.() || window.confirm('放弃尚未保存的修改？'));
  }

  function warnOnLeaving(event) {
    if (draftChanged?.()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  function clearDraft() {
    draftChanged = null;
    window.removeEventListener('beforeunload', warnOnLeaving);
  }

  function editorForm(className, fields, saveValue, closeEditor, extraActions = []) {
    const form = node('form', 'cell-editor ' + className);
    const controls = node('div', 'cell-editor-controls');
    const save = node('button', '', '保存');
    save.type = 'submit';
    const cancel = node('button', '', '取消');
    cancel.type = 'button';
    const error = node('span', 'cell-editor-error');
    error.setAttribute('role', 'status');

    form.addEventListener('input', () => { error.textContent = ''; });
    form.addEventListener('keydown', event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (mayDiscardDraft()) closeEditor(false);
      } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    cancel.addEventListener('click', () => closeEditor(false));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (savingDraft) return;
      savingDraft = true;
      form.inert = true;
      try {
        await saveValue();
      } catch (reason) {
        error.textContent = reason instanceof DOMException
          ? '保存失败，请检查浏览器存储后重试。'
          : reason?.message || '保存失败，请重试。';
        return;
      } finally {
        savingDraft = false;
        form.inert = false;
        if (error.textContent) save.focus();
      }
      closeEditor(true);
    });
    controls.append(...extraActions, save, cancel);
    form.append(...fields, error, controls);
    const values = () => JSON.stringify(Array.from(form.querySelectorAll('input, textarea'), field => field.value));
    const initialValues = values();
    draftChanged = () => form.isConnected && values() !== initialValues;
    window.addEventListener('beforeunload', warnOnLeaving);
    return form;
  }

  function draftInput(label, draft, field, lang) {
    const input = node('input');
    input.type = 'text';
    input.lang = lang;
    input.value = draft[field] ?? '';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', label);
    input.addEventListener('input', () => { draft[field] = input.value; });
    return input;
  }

  function pencil(entry, label, open, cell) {
    const button = pencilTemplate.content.firstElementChild.cloneNode(true);
    button.title = label;
    button.setAttribute('aria-label', label + '（第 ' + entry.number + ' 词）');
    if (detailDialog.contains(cell)) {
      button.removeAttribute('aria-haspopup');
      button.setAttribute('aria-controls', cell.id);
    }
    button.addEventListener('click', open);
    return button;
  }

  function textWithPencil(content, button) {
    const line = node('span', 'pencil-line');
    line.append(content, button);
    return line;
  }

  function refreshEditedRow(entry, redraw) {
    searchIndex.delete(entry.id);
    const selector = redraw === renderNote ? '.note' : '.sense-cell';
    const row = rowAudio.get(entry.id)?.closest('tr');
    if (query) {
      render();
      return rowAudio.get(entry.id)?.closest('tr')?.querySelector(selector);
    }
    const cell = row?.querySelector(selector);
    if (cell) redraw(cell, entry);
    return cell;
  }

  // P0 FIX: Query .detail-section descendants safely (was detailBody.children -> undefined crash!)
  function showCellEditor(title, entry, cell, redraw, makeForm) {
    if (detailDialog.contains(cell)) {
      if (cancelDetailEditor) return;
      const otherSections = Array.from(detailBody.querySelectorAll('.detail-section'))
        .filter(section => !section.contains(cell));
      const artEl = byId('detail-art');
      const artWasVisible = Boolean(artEl && !artEl.hidden);
      const readingPosition = detailBody.scrollTop;
      const close = saved => {
        clearDraft();
        cancelDetailEditor = null;
        detailBody.classList.remove('editing-detail');
        for (const section of otherSections) section.hidden = false;
        if (artEl && artWasVisible) artEl.hidden = false;
        redraw(cell, entry);
        cell.scrollTop = 0;
        detailBody.scrollTop = readingPosition;
        if (saved) refreshEditedRow(entry, redraw);
        syncDetailControls();
        cell.querySelector('.cell-edit-trigger')?.focus({ preventScroll: true });
      };
      const form = makeForm(close);
      form.setAttribute('aria-label', title);
      cancelDetailEditor = () => close(false);
      cell.replaceChildren(form);
      for (const section of otherSections) section.hidden = true;
      if (artEl) artEl.hidden = true;
      detailBody.classList.add('editing-detail');
      detailBody.scrollTop = 0;
      syncDetailControls();
      form.querySelector('input, textarea')?.focus({ preventScroll: true });
      return;
    }
    const heading = node('h2', '', title);
    heading.id = 'word-editor-title';
    const word = node('p', 'word-editor-term', wordLabel(entry));
    const form = makeForm(saved => {
      clearDraft();
      editDialog.close();
      const tableCell = saved ? refreshEditedRow(entry, redraw) : cell;
      const editTrigger = tableCell?.querySelector('.cell-edit-trigger');
      if (editTrigger) editTrigger.focus({ preventScroll: true });
      else search.focus();
    });
    editDialog.replaceChildren(heading, word, form);
    editDialog.showModal();
  }

  function readNote(id) {
    try {
      const unified = notesStore?.get(id);
      if (typeof unified === 'string' && unified.length) return unified;
    } catch {}
    const backedUpNote = clearedNotes.has(id) ? '' : bundledEdit(id)?.note ?? '';
    try {
      const legacy = localStorage.getItem(noteKey(id));
      if (legacy !== null) return legacy;
      return backedUpNote;
    } catch {
      return backedUpNote;
    }
  }

  function renderNote(cell, entry) {
    const note = readNote(entry.id);
    const inTable = cell.classList.contains('note');
    if (inTable) cell.classList.toggle('is-empty-note', !note);
    const guarded = inTable ? noteGuard() : hideDetailWord.checked || hideDetailMeaning.checked;
    if (hiddenFields.note || guarded) {
      if (!note) {
        const placeholder = node('span', 'note-empty-placeholder', '—');
        placeholder.setAttribute('aria-label', '暂无笔记');
        cell.replaceChildren(placeholder);
        return;
      }
      const content = node('span', 'note-text', note);
      cell.replaceChildren(coveredAnswer('note-cover', content, '第 ' + entry.number + ' 词的笔记'));
      return;
    }
    const edit = pencil(entry, note ? '编辑笔记' : '添加笔记', () => openNoteEditor(cell, entry), cell);
    const content = note ? resultText('note-text', note)
      : detailDialog.contains(cell) ? node('span', 'detail-empty', '还没有笔记') : null;
    cell.replaceChildren(content ? textWithPencil(content, edit) : edit);
  }

  function openNoteEditor(cell, entry) {
    const input = node('textarea');
    input.rows = 3;
    input.maxLength = 5000;
    input.value = readNote(entry.id);
    input.setAttribute('aria-label', '笔记');
    showCellEditor('编辑笔记', entry, cell, renderNote, close =>
      editorForm('note-editor', [input], async () => {
        const clean = input.value.trim() ? input.value : '';
        if (notesStore) await notesStore.save(entry.id, clean);
        clearedNotes = setResetMarker(CLEARED_NOTES, entry.id, !clean);
        if (!notesStore && clean) localStorage.setItem(noteKey(entry.id), clean);
        else localStorage.removeItem(noteKey(entry.id));
      }, close));
  }

  function coveredAnswer(className, content, label, spokenAnswer = content.textContent) {
    const button = node('button', className + ' covered-answer');
    button.type = 'button';
    content.classList.add('answer-value');
    button.append(content);
    function setRevealed(revealed) {
      button.setAttribute('aria-pressed', String(revealed));
      button.setAttribute('aria-label', revealed ? '遮盖' + label + '，' + spokenAnswer : '显示' + label);
    }
    setRevealed(false);
    button.addEventListener('click', () => setRevealed(button.getAttribute('aria-pressed') === 'false'));
    return button;
  }

  function renderSenses(cell, entry) {
    const senses = getSenses(entry);
    const inDetail = cell.id === 'detail-senses';
    const masked = inDetail ? hideDetailMeaning.checked : hiddenFields.meaning;
    const list = node('span', 'sense-groups');
    const groups = new Map();
    for (const { pos, meaning } of senses.length ? senses : [{}]) {
      const label = pos || '';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(meaning || '–');
    }

    const edit = masked ? null : pencil(entry, senses.length ? '编辑中文释义' : '添加中文释义', () => openSenseEditor(cell, entry), cell);
    for (const [groupIndex, [pos, meanings]] of [...groups].entries()) {
      const definition = node('span', 'meaning');
      const items = inDetail ? node('span', 'detail-sense-items') : definition;
      if (inDetail && pos) definition.append(node('span', 'detail-pos', pos));
      for (const [index, meaning] of meanings.entries()) {
        const item = node('span', 'sense-item');
        if (index < meanings.length - 1 && !/[；;，,。.!?！？]$/.test(meaning.trim())) {
          item.classList.add('sense-continues');
        }
        if (pos && !inDetail) item.append(node('span', 'pos', pos));
        const text = resultText('sense-text', meaning);
        const hasEdit = edit && groupIndex === 0 && index === meanings.length - 1;
        item.append(hasEdit ? textWithPencil(text, edit) : text);
        items.append(item);
      }
      if (inDetail) definition.append(items);
      list.append(definition);
    }
    if (masked) {
      const spokenAnswer = senses.map(({ pos, meaning }) => [pos, meaning].filter(Boolean).join(' ')).join('，');
      cell.replaceChildren(coveredAnswer('meaning-cover', list, '第 ' + entry.number + ' 词的中文意思', spokenAnswer || '暂无中文意思'));
    } else {
      cell.replaceChildren(list);
    }
  }

  function openSenseEditor(cell, entry) {
    const draft = getSenses(entry).map(sense => ({ pos: sense.pos ?? '', meaning: sense.meaning ?? '' }));
    if (!draft.length) draft.push({ pos: '', meaning: '' });
    const fields = node('div', 'sense-editor-fields');
    function renderFields(focusIndex) {
      fields.replaceChildren();
      for (const [index, sense] of draft.entries()) {
        const row = node('div', 'sense-editor-row');
        const pos = draftInput('第 ' + (index + 1) + ' 条词性', sense, 'pos', 'en');
        pos.placeholder = '词性';
        const meaning = draftInput('第 ' + (index + 1) + ' 条中文释义', sense, 'meaning', 'zh-CN');
        meaning.placeholder = '中文释义';
        const remove = node('button', 'sense-remove', '×');
        remove.type = 'button';
        remove.title = '移除该义项';
        remove.setAttribute('aria-label', '移除第 ' + (index + 1) + ' 条义项');
        remove.addEventListener('click', () => {
          draft.splice(index, 1);
          renderFields(Math.min(index, draft.length - 1));
        });
        row.append(pos, meaning, remove);
        fields.append(row);
      }
      if (focusIndex >= 0) fields.querySelectorAll('input[lang="zh-CN"]')[focusIndex]?.focus();
      else if (focusIndex === -1) add.focus();
    }

    const add = node('button', 'add-sense', '添加义项');
    add.type = 'button';
    add.addEventListener('click', () => {
      draft.push({ pos: '', meaning: '' });
      renderFields(draft.length - 1);
    });
    renderFields();
    showCellEditor('编辑中文释义', entry, cell, renderSenses, close =>
      editorForm('sense-editor', [fields], async () => {
        const saved = draft.map(sense => ({ pos: sense.pos.trim(), meaning: sense.meaning.trim() }))
          .filter(sense => sense.meaning);
        if (meaningsStore) {
          if (saved.length) {
            const grouped = [];
            for (const s of saved) {
              const existing = grouped.find(g => g.pos === s.pos);
              if (existing) existing.text += '；' + s.meaning;
              else grouped.push({ pos: s.pos, text: s.meaning });
            }
            await meaningsStore.saveGroups(entry, grouped);
          } else {
            await meaningsStore.reset(entry);
          }
        }
        resetSenses = setResetMarker(RESET_SENSES, entry.id, !saved.length);
        if (meaningsStore || !saved.length) localStorage.removeItem(sensesKey(entry.id));
        else localStorage.setItem(sensesKey(entry.id), JSON.stringify(saved));
      }, close, [add]));
  }

  function renderWord(cell, entry) {
    if (hiddenFields.word) {
      const stack = node('span', 'headword-stack');
      const value = node('span', '', entry.word);
      value.lang = 'en-US';
      stack.append(value);
      if (entry.ipa) {
        const ipa = node('span', 'word-ipa', entry.ipa);
        ipa.lang = 'en-US';
        stack.append(ipa);
      }
      cell.replaceChildren(
        coveredAnswer('word-text', stack, '第 ' + entry.number + ' 词的英文', [entry.word, entry.ipa].filter(Boolean).join(' '))
      );
      return;
    }

    const stack = node('div', 'headword-stack');
    const button = node('button', 'word-text');
    button.append(resultText('', entry.word));
    button.type = 'button';
    button.lang = 'en-US';
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', 'word-detail');
    if (entry.ipa) button.title = entry.ipa;
    button.addEventListener('click', () => openDetail(entry));
    stack.append(button);
    if (query && Array.isArray(entry.alt) && !normalize(entry.word).includes(query)) {
      const variant = entry.alt.find(word => normalize(word).includes(query));
      if (variant) {
        const alt = resultText('word-variant', variant);
        alt.lang = 'en';
        stack.append(alt);
      }
    }
    if (entry.ipa) {
      const ipa = node('span', 'word-ipa', entry.ipa);
      ipa.lang = 'en-US';
      stack.append(ipa);
    }
    cell.replaceChildren(stack);
  }

  function syncDetailControls() {
    const index = detailEntries.findIndex(entry => entry.id === detailEntry?.id);
    byId('detail-previous').disabled = Boolean(cancelDetailEditor) || index <= 0;
    byId('detail-next').disabled = Boolean(cancelDetailEditor) || index >= detailEntries.length - 1;
    byId('detail-position').textContent = (index + 1) + ' / ' + detailEntries.length;
    for (const button of detailDialog.querySelectorAll('.cell-edit-trigger')) {
      button.disabled = Boolean(cancelDetailEditor);
    }
    for (const button of detailActionButtons) button.disabled = Boolean(cancelDetailEditor);
    if (cancelDetailEditor) setDetailMenu(null);
  }

  function setDetailMenu(activeButton) {
    for (const button of detailActionButtons) {
      const open = button === activeButton;
      byId(button.getAttribute('aria-controls')).hidden = !open;
      button.setAttribute('aria-expanded', String(open));
    }
  }

  function renderDetailHeading(entry) {
    const title = byId('detail-word');
    byId('detail-image').alt = hideDetailWord.checked ? '单词插画' : entry.word + ' 插画';
    title.lang = hideDetailWord.checked ? 'zh-CN' : 'en-US';
    if (hideDetailWord.checked) {
      const value = node('span', '', entry.word);
      value.lang = 'en-US';
      title.replaceChildren(
        coveredAnswer('detail-word-cover', value, '英文和音标', [entry.word, entry.ipa].filter(Boolean).join('，'))
      );
    } else {
      title.textContent = entry.word;
    }
  }

  function updateDetailArt(entry) {
    const art = byId('detail-art');
    const img = byId('detail-image');
    if (!art || !img) return;
    const src = wordImages.get(entry.id);
    if (src) {
      img.src = src;
      art.hidden = false;
    } else {
      art.hidden = true;
      img.removeAttribute('src');
    }
  }

  function renderDetail(entry) {
    detailEntry = entry;
    renderDetailHeading(entry);
    const meta = chapterMeta.get(entry.chapter);
    byId('detail-chapter').textContent = meta
      ? (meta.code + ' · ' + meta.name)
      : byId('current-chapter').textContent;
    byId('detail-result-scope').hidden = !normalize(search.value);
    byId('detail-ipa').textContent = entry.ipa || '';
    byId('detail-ipa').hidden = !entry.ipa;
    byId('detail-audio-status').textContent = '';
    const studyBtn = byId('detail-study-link');
    if (studyBtn) {
      const url = new URL('./app/index.html', window.location.href);
      url.hash = '/study?w=' + encodeURIComponent(entry.id);
      studyBtn.href = url.href;
    }
    updateDetailArt(entry);
    renderSenses(byId('detail-senses'), entry);
    renderNote(byId('detail-note'), entry);
    syncDetailControls();
    setRowAudio(entry, current?.id === entry.id);
    detailBody.scrollTop = 0;
    byId('detail-senses').scrollTop = 0;
    byId('detail-note').scrollTop = 0;
  }

  function openDetail(entry, restored) {
    stopAudio();
    detailEntries = [...visible];
    detailOriginId = restored?.originId || entry.id;
    detailScroll = restored?.pageScroll || { x: window.scrollX, y: window.scrollY };
    hideDetailMeaning.checked = hiddenFields.meaning || detailMeaningPreference;
    if (restored) {
      hideDetailWord.checked = restored.hideWord;
      hideDetailMeaning.checked = restored.hideMeaning;
    }
    renderDetail(entry);
    document.documentElement.classList.add('word-detail-open');
    detailDialog.showModal();
    if (restored) detailBody.scrollTop = restored.top;
    else if (playback.auto) playDetailWord();
  }

  function moveDetail(direction) {
    if (cancelDetailEditor) return;
    const index = detailEntries.findIndex(entry => entry.id === detailEntry?.id);
    const entry = detailEntries[index + direction];
    if (!entry) return;
    stopAudio();
    renderDetail(entry);
    if (playback.auto) playDetailWord();
  }

  function closeDetail() {
    if (cancelDetailEditor && !mayDiscardDraft()) return;
    cancelDetailEditor?.();
    detailDialog.close();
  }

  function renderRow(entry) {
    const row = node('tr');
    row.append(node('td', 'number', entry.number));

    const sound = node('td', 'audio');
    const button = node('button');
    button.type = 'button';
    button.append(detailAudio.firstElementChild.cloneNode(true));
    button.addEventListener('click', () => toggleAudio(entry));
    rowAudio.set(entry.id, button);
    sound.append(button);
    row.append(sound);

    const headword = node('th', 'headword');
    headword.scope = 'row';
    renderWord(headword, entry);
    row.append(headword);

    const meaning = node('td', 'sense-cell');
    renderSenses(meaning, entry);
    row.append(meaning);

    const note = node('td', 'note');
    renderNote(note, entry);
    row.append(note);
    return row;
  }

  function resultText(className, text) {
    const span = node('span', className);
    const start = query ? text.toLowerCase().indexOf(query) : -1;
    if (start < 0) span.textContent = text;
    else span.append(text.slice(0, start), node('mark', '', text.slice(start, start + query.length)),
      text.slice(start + query.length));
    return span;
  }

  // Keep the original book order within each group. A note mentioning a word
  // should never move ahead of the entry for that word or its spelling variants.
  function searchEntries(source) {
    const groups = [[], [], [], [], []];
    for (const entry of source) {
      let index = searchIndex.get(entry.id);
      if (!index) {
        index = {
          forms: [entry.word, ...(entry.alt || [])].map(normalize),
          senses: getSenses(entry).map(sense => normalize(sense.meaning || '')),
          note: normalize(readNote(entry.id))
        };
        searchIndex.set(entry.id, index);
      }
      if (index.forms.includes(query)) groups[0].push(entry);
      else if (index.forms.some(form => form.startsWith(query))) groups[1].push(entry);
      else if (index.forms.some(form => form.includes(query))) groups[2].push(entry);
      else if (index.senses.some(meaning => meaning.includes(query))) groups[3].push(entry);
      else if (index.note.includes(query)) groups[4].push(entry);
    }
    return groups.flat();
  }

  function syncSearchScope() {
    const chapterItem = chapterItems.get(activeChapter);
    if (searchScope === 'chapter') chapterItem.setAttribute('aria-current', 'true');
    else chapterItem.removeAttribute('aria-current');
    scopeChapterBtn?.setAttribute('aria-pressed', String(searchScope === 'chapter'));
    scopeAllBtn?.setAttribute('aria-pressed', String(searchScope === 'all'));
    scopeFavBtn?.setAttribute('aria-pressed', String(searchScope === 'favorites'));
    search.placeholder = narrowScreen.matches ? '查词或笔记' : '搜索单词、释义或笔记';
  }

  function resetResults() {
    stopAudio();
    allLimit = ALL_PAGE_STEP;
    syncSearchScope();
    render();
    tableScroller.scrollTo(0, 0);
  }

  function setSearchScope(nextScope) {
    if (nextScope === searchScope) return;
    searchScope = nextScope;
    resetResults();
  }

  function render() {
    query = normalize(search.value);
    const inAll = searchScope === 'all';
    const inFav = searchScope === 'favorites';
    const favSet = inFav ? readIds(FAVORITES_KEY) : null;
    const source = inAll
      ? allEntries
      : inFav
        ? allEntries.filter(entry => favSet.has(entry.id))
        : chapterWords.get(activeChapter);
    const matched = query ? searchEntries(source) : source;
    const truncated = inAll && matched.length > allLimit;
    visible = truncated ? matched.slice(0, allLimit) : matched;

    const chapter = chapterMeta.get(activeChapter);
    const heading = byId('current-chapter');
    if (inAll || inFav) heading.textContent = inAll ? '全书词库' : '我的收藏';
    else heading.replaceChildren(node('span', 'chapter-code', chapter.code), ' ' + chapter.name);
    byId('chapter-subtitle').textContent = inAll || inFav ? '' : chapter.subtitle;
    byId('number-heading').textContent = inAll || inFav ? '章节' : '序号';
    byId('chapter-status').textContent = truncated
      ? '已显示 ' + visible.length.toLocaleString('zh-CN') + ' / ' + matched.length.toLocaleString('zh-CN') + ' 词'
      : (query ? '找到 ' : '') + matched.length.toLocaleString('zh-CN') + ' 词';

    chapterButton.disabled = !visible.length;
    if (printButton) printButton.disabled = !visible.length;
    if (!sequence) setChapterPlaying(false);

    if (loadMoreWrap && loadMoreBtn && loadAllBtn) {
      if (truncated) {
        const remaining = matched.length - visible.length;
        const step = Math.min(ALL_PAGE_STEP, remaining);
        loadMoreBtn.textContent = '再加载 ' + step + ' 词（剩余 ' + remaining.toLocaleString('zh-CN') + ' 词）';
        loadAllBtn.textContent = '展开全部 ' + matched.length.toLocaleString('zh-CN') + ' 词';
        loadMoreWrap.hidden = false;
      } else {
        loadMoreWrap.hidden = true;
      }
    }

    rowAudio.clear();
    const fragment = document.createDocumentFragment();
    if (visible.length) {
      for (const entry of visible) {
        const row = renderRow(entry);
        if (inAll || inFav) {
          const meta = chapterMeta.get(entry.chapter);
          if (meta) {
            const numCell = row.querySelector('.number');
            if (numCell) {
              numCell.textContent = meta.code;
              numCell.title = meta.name;
              numCell.setAttribute('aria-label', '第 ' + meta.code + ' 章 ' + meta.name);
            }
          }
        }
        fragment.append(row);
      }
    } else {
      const row = node('tr');
      const empty = node('td', 'empty', inFav
        ? (query ? '收藏中没有匹配的单词' : '还没有收藏的单词，可在「词卡学习」中点星标收藏')
        : inAll ? '全书没有匹配的单词' : '本章没有匹配的单词');
      empty.colSpan = 5;
      if (query) {
        const retry = node('button', 'search-retry', inAll ? '清空搜索' : '在全书中查找');
        retry.type = 'button';
        retry.addEventListener('click', () => {
          if (inAll) { search.value = ''; resetResults(); }
          else setSearchScope('all');
          search.focus();
        });
        empty.append(retry);
      }
      row.append(empty);
      fragment.append(row);
    }
    words.replaceChildren(fragment);
    for (const entry of visible) setRowAudio(entry, current?.id === entry.id);
  }

  function syncDirectory() {
    const open = narrowScreen.matches ? mobileDirectoryOpen : desktopDirectoryOpen;
    const hadFocus = directory.contains(document.activeElement);
    directory.hidden = !open;
    directoryToggle.setAttribute('aria-expanded', String(open));
    directoryToggle.setAttribute('aria-label', open ? '收起章节目录' : '展开章节目录');
    if (!open) {
      if (hadFocus) directoryToggle.focus({ preventScroll: true });
      return;
    }
    const selected = chapterItems.get(activeChapter).getBoundingClientRect();
    const list = directoryList.getBoundingClientRect();
    if (selected.top < list.top) directoryList.scrollTop += selected.top - list.top;
    if (selected.bottom > list.bottom) directoryList.scrollTop += selected.bottom - list.bottom;
  }

  function setDirectoryOpen(open) {
    if (narrowScreen.matches) mobileDirectoryOpen = open;
    else desktopDirectoryOpen = open;
    syncDirectory();
    if (open) chapterItems.get(activeChapter).focus({ preventScroll: true });
    else directoryToggle.focus({ preventScroll: true });
  }

  function saveView() {
    const view = {
      chapter: activeChapter, search: search.value, searchScope, allLimit, hiddenFields, desktopDirectoryOpen, mobileDirectoryOpen,
      top: tableScroller.scrollTop, left: tableScroller.scrollLeft
    };
    if (detailDialog.open && detailEntry) {
      view.detail = {
        id: detailEntry.id, originId: detailOriginId, pageScroll: detailScroll, top: detailBody.scrollTop,
        hideWord: hideDetailWord.checked, hideMeaning: hideDetailMeaning.checked
      };
    }
    try {
      sessionStorage.setItem(viewKey, JSON.stringify(view));
    } catch {
      // Storage may be unavailable in restricted contexts.
    }
  }

  function selectChapter(chapterId) {
    searchScope = 'chapter';
    chapterItems.get(activeChapter).removeAttribute('aria-current');
    activeChapter = chapterId;
    chapterItems.get(activeChapter).setAttribute('aria-current', 'true');
    try {
      localStorage.setItem(storageKey, activeChapter);
    } catch {}
    search.value = '';
    resetResults();
    if (narrowScreen.matches) setDirectoryOpen(false);
    window.scrollTo(0, 0);
    const url = new URL(location.href);
    if (url.protocol !== 'file:') {
      url.searchParams.set('chapter', activeChapter);
      url.searchParams.delete('view');
    }
    history.replaceState(history.state, '', url);
  }

  function syncColumnUI(field) {
    const toggle = columnToggles.find(t => t.field === field);
    if (!toggle) return;
    const guarded = field === 'note' && noteGuard();
    const hidden = hiddenFields[field] || guarded;
    const action = hidden ? '显示全部' : '隐藏';
    toggle.button.setAttribute('aria-pressed', String(hidden));
    toggle.button.disabled = guarded;
    toggle.button.title = guarded ? '自测时自动遮住笔记，点单条笔记可查看' : action + toggle.label;
    toggle.button.setAttribute('aria-label', toggle.button.title);
    toggle.button.querySelector('use').setAttribute('href', hidden ? '#icon-eye-off' : '#icon-eye');
    for (const btn of mobileMaskButtons) {
      if (btn.dataset.proxyToggle !== field) continue;
      btn.setAttribute('aria-pressed', String(hidden));
      btn.disabled = guarded;
      btn.title = toggle.button.title;
    }
  }

  function redrawColumn(field) {
    const toggle = columnToggles.find(t => t.field === field);
    if (!toggle) return;
    for (const entry of visible) {
      const row = rowAudio.get(entry.id)?.closest('tr');
      if (!row) continue;
      const cell = row.querySelector(toggle.selector);
      if (cell) toggle.redraw(cell, entry);
      if (field === 'word') setRowAudio(entry, current?.id === entry.id);
    }
    if (field === 'word' && current) status.textContent = '正在播放' + wordLabel(current);
  }

  function toggleColumnMask(field) {
    hiddenFields[field] = !hiddenFields[field];
    syncColumnUI(field);
    redrawColumn(field);
    if (field !== 'note') {
      syncColumnUI('note');
      redrawColumn('note');
    }
  }

  /* ================= A4 PRINT STUDIO & ANTI-SPOILER ENGINE ================= */
  const PRINT_PRESETS = {
    'dictation-en': {
      label: 'A4 双栏 · 默英文自测卷',
      cols: 2, maskWord: true, maskMeaning: false, ipa: false, checks: true, hideNotes: true, meta: true
    },
    'dictation-zh': {
      label: 'A4 双栏 · 默中文自测卷',
      cols: 2, maskWord: false, maskMeaning: true, ipa: true, checks: true, hideNotes: true, meta: true
    },
    'compact-2col': {
      label: 'A4 双栏 · 便携速记表',
      cols: 2, maskWord: false, maskMeaning: false, ipa: true, checks: false, hideNotes: true, meta: false
    },
    'full-notes': {
      label: 'A4 单栏 · 归档复盘表',
      cols: 1, maskWord: null, maskMeaning: null, ipa: true, checks: false, hideNotes: false, meta: false
    }
  };

  let activePresetKey = 'dictation-en';
  let studioPrinting = false;
  let savedHiddenBeforePrint = null;

  const psPresetBtns = printDialog ? Array.from(printDialog.querySelectorAll('.ps-preset[data-preset]')) : [];
  const psOptIpa = byId('ps-opt-ipa');
  const psOptChecks = byId('ps-opt-checks');
  const psOptHideNotes = byId('ps-opt-hide-notes');
  const psOptMeta = byId('ps-opt-meta');
  const psEstimate = byId('ps-estimate');
  const psScopeSummary = byId('ps-scope-summary');

  function formatTodayDate() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function updatePrintStudioEstimate() {
    if (!psEstimate) return;
    const preset = PRINT_PRESETS[activePresetKey] || PRINT_PRESETS['dictation-en'];
    const count = visible.length;
    const perPage = preset.cols === 2 ? (psOptIpa?.checked ? 54 : 62) : 24;
    const pages = Math.max(1, Math.ceil(count / perPage));
    psEstimate.textContent = '预计约 ' + pages + ' 页 A4 · ' + (preset.cols === 2 ? '双栏省纸' : '单栏完整') + ' · 省墨黑白优化';
  }

  function selectPrintPreset(key) {
    const preset = PRINT_PRESETS[key];
    if (!preset) return;
    activePresetKey = key;
    for (const btn of psPresetBtns) {
      btn.setAttribute('aria-checked', String(btn.dataset.preset === key));
    }
    const maskWord = preset.maskWord ?? hiddenFields.word;
    if (psOptIpa) {
      psOptIpa.checked = preset.ipa && !maskWord;
      psOptIpa.disabled = maskWord;
      psOptIpa.closest('.ps-opt')?.classList.toggle('is-disabled', maskWord);
    }
    if (psOptChecks) psOptChecks.checked = preset.checks;
    if (psOptHideNotes) {
      const lockNotes = preset.cols === 2 || maskWord || (preset.maskMeaning ?? hiddenFields.meaning);
      psOptHideNotes.checked = preset.hideNotes || lockNotes || hiddenFields.note || hiddenFields.meaning;
      psOptHideNotes.disabled = lockNotes;
      psOptHideNotes.closest('.ps-opt')?.classList.toggle('is-disabled', lockNotes);
    }
    if (psOptMeta) psOptMeta.checked = preset.meta;
    updatePrintStudioEstimate();
  }

  function fillPrintHeader(modeLabel) {
    const titleEl = byId('print-sheet-title');
    const modeEl = byId('print-sheet-mode');
    const dateEl = byId('print-sheet-date');
    const countEl = byId('print-sheet-count');
    if (titleEl) titleEl.textContent = byId('current-chapter')?.textContent || '雅思词汇真经';
    if (modeEl) modeEl.textContent = modeLabel;
    if (dateEl) dateEl.textContent = formatTodayDate();
    if (countEl) {
      const kw = normalize(search.value);
      countEl.textContent = (kw && !hiddenFields.word && !hiddenFields.meaning && !hiddenFields.note
        ? '筛选 "' + search.value.trim() + '" · ' : '') + '共 ' + visible.length.toLocaleString('zh-CN') + ' 词';
    }
  }

  function openPrintStudio() {
    stopAudio();
    if (!printDialog) {
      window.print();
      return;
    }
    // Default smartly to user's current screen mask state if they already hid a column
    const initialPreset = hiddenFields.word ? 'dictation-en'
      : hiddenFields.meaning ? 'dictation-zh'
        : activePresetKey;
    if (psScopeSummary) {
      psScopeSummary.textContent = (byId('current-chapter')?.textContent || '') + ' · 当前列表共 '
        + visible.length.toLocaleString('zh-CN') + ' 词';
    }
    selectPrintPreset(initialPreset);
    printDialog.showModal();
  }

  function executeStudioPrint() {
    const preset = PRINT_PRESETS[activePresetKey] || PRINT_PRESETS['dictation-en'];
    studioPrinting = true;
    savedHiddenBeforePrint = { ...hiddenFields };

    const targetWord = preset.maskWord === null ? hiddenFields.word : preset.maskWord;
    const targetMeaning = preset.maskMeaning === null ? hiddenFields.meaning : preset.maskMeaning;
    const hideNotes = Boolean(psOptHideNotes?.checked || preset.cols === 2 || targetWord || targetMeaning);

    if (hiddenFields.word !== targetWord) {
      hiddenFields.word = targetWord;
      redrawColumn('word');
    }
    if (hiddenFields.meaning !== targetMeaning) {
      hiddenFields.meaning = targetMeaning;
      redrawColumn('meaning');
    }
    if (hiddenFields.note !== hideNotes) {
      hiddenFields.note = hideNotes;
      redrawColumn('note');
    }

    document.body.dataset.printCols = String(preset.cols);
    document.body.dataset.printIpa = String(Boolean(psOptIpa?.checked));
    document.body.dataset.printChecks = String(Boolean(psOptChecks?.checked));
    document.body.dataset.printNotes = String(!hideNotes && preset.cols !== 2);
    document.body.dataset.printMeta = String(Boolean(psOptMeta?.checked));
    fillPrintHeader(preset.label);

    printDialog.close();
    requestAnimationFrame(() => window.print());
  }

  function restoreAfterPrint() {
    if (savedHiddenBeforePrint) {
      for (const field of ['word', 'meaning', 'note']) {
        if (hiddenFields[field] !== savedHiddenBeforePrint[field]) {
          hiddenFields[field] = savedHiddenBeforePrint[field];
          syncColumnUI(field);
          redrawColumn(field);
        }
      }
      savedHiddenBeforePrint = null;
    }
    studioPrinting = false;
    delete document.body.dataset.printCols;
    delete document.body.dataset.printIpa;
    delete document.body.dataset.printChecks;
    delete document.body.dataset.printNotes;
    delete document.body.dataset.printMeta;
  }

  // Fallback for direct Ctrl+P: automatically populate header + enforce anti-spoiler note guard
  window.addEventListener('beforeprint', () => {
    if (studioPrinting) return;
    const isDictation = hiddenFields.word || hiddenFields.meaning;
    const modeLabel = hiddenFields.word
      ? '默英文自测卷（已自动隐藏笔记防剧透）'
      : hiddenFields.meaning
        ? '默中文自测卷'
        : '词汇表打印稿';
    document.body.dataset.printCols = '1';
    document.body.dataset.printIpa = 'true';
    document.body.dataset.printChecks = String(isDictation);
    document.body.dataset.printNotes = String(!isDictation && !hiddenFields.note);
    document.body.dataset.printMeta = String(isDictation);
    fillPrintHeader(modeLabel);
  });
  window.addEventListener('afterprint', restoreAfterPrint);

  if (printDialog) {
    for (const btn of psPresetBtns) {
      btn.addEventListener('click', () => selectPrintPreset(btn.dataset.preset));
      btn.addEventListener('keydown', event => {
        const idx = psPresetBtns.indexOf(btn);
        let next = -1;
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (idx + 1) % psPresetBtns.length;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (idx - 1 + psPresetBtns.length) % psPresetBtns.length;
        if (next >= 0) {
          event.preventDefault();
          selectPrintPreset(psPresetBtns[next].dataset.preset);
          psPresetBtns[next].focus();
        }
      });
    }
    psOptIpa?.addEventListener('change', updatePrintStudioEstimate);
    byId('ps-close')?.addEventListener('click', () => printDialog.close());
    byId('ps-cancel')?.addEventListener('click', () => printDialog.close());
    byId('ps-confirm')?.addEventListener('click', executeStudioPrint);
    printDialog.addEventListener('click', event => {
      if (event.target === printDialog) {
        const box = printDialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) {
          printDialog.close();
        }
      }
    });
  }

  /* ================= EVENT BINDINGS ================= */
  directoryToggle.addEventListener('click', () => setDirectoryOpen(directory.hidden));
  byId('close-directory').addEventListener('click', () => setDirectoryOpen(false));
  directory.addEventListener('keydown', event => {
    if (event.key === 'Escape') setDirectoryOpen(false);
  });
  narrowScreen.addEventListener('change', syncDirectory);
  narrowScreen.addEventListener('change', syncSearchScope);
  syncDirectory();

  search.addEventListener('input', resetResults);
  search.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || !query || hiddenFields.word) return;
    event.preventDefault();
    if (visible.length) openDetail(visible[0]);
    else if (searchScope !== 'all') setSearchScope('all');
  });
  // Apply changes from the reader tab without tearing down an open editor,
  // replacing a print preview or changing the current detail queue.
  let refreshPending = false;
  function refreshSharedData() {
    if (!refreshPending || editDialog.open || detailDialog.open || printDialog?.open || studioPrinting) return;
    refreshPending = false;
    clearedNotes = readIds(CLEARED_NOTES);
    resetSenses = readIds(RESET_SENSES);
    searchIndex.clear();
    if (sequence) stopAudio();
    render();
  }
  function queueSharedRefresh() {
    if (refreshPending) return;
    refreshPending = true;
    setTimeout(refreshSharedData, 30);
  }
  window.addEventListener('storage', ({ key }) => {
    if (key === FAVORITES_KEY && searchScope !== 'favorites') return;
    if (key === null || [FAVORITES_KEY, CLEARED_NOTES, RESET_SENSES,
      'wordspace.word-notes.v1', 'wordspace.simple-meanings.v1'].includes(key)
      || key.startsWith('cijian-vocabulary-note:') || key.startsWith('cijian-vocabulary-senses:')) {
      queueSharedRefresh();
    }
  });
  for (const dialog of [editDialog, detailDialog, printDialog]) {
    dialog?.addEventListener('close', () => requestAnimationFrame(refreshSharedData));
  }
  window.addEventListener('afterprint', refreshSharedData);
  window.addEventListener('pageshow', event => {
    if (event.persisted) queueSharedRefresh();
  });
  scopeChapterBtn?.addEventListener('click', () => setSearchScope('chapter'));
  scopeAllBtn?.addEventListener('click', () => {
    setSearchScope('all');
    search.focus();
  });
  scopeFavBtn?.addEventListener('click', () => setSearchScope('favorites'));
  loadMoreBtn?.addEventListener('click', () => {
    allLimit += ALL_PAGE_STEP;
    render();
  });
  loadAllBtn?.addEventListener('click', () => {
    allLimit = allEntries.length;
    render();
  });

  printButton?.addEventListener('click', openPrintStudio);

  document.addEventListener('keydown', event => {
    if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey
      && !detailDialog.open && !editDialog.open && !printDialog?.open) {
      const tag = event.target?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        event.preventDefault();
        search.focus();
        search.select();
      }
    }
  });

  document.addEventListener('click', event => {
    if (event.pointerType !== 'touch' && !hoverless.matches) return;
    const row = event.composedPath().find(target => target instanceof HTMLTableRowElement && target.parentElement === words) ?? null;
    const revealed = words.querySelector('.pencils-revealed');
    if (row === revealed) return;
    revealed?.classList.remove('pencils-revealed');
    row?.classList.add('pencils-revealed');
  });

  editDialog.addEventListener('cancel', event => {
    if (!mayDiscardDraft()) event.preventDefault();
    else clearDraft();
  });
  editDialog.addEventListener('close', () => {
    if (!editDialog.open) editDialog.replaceChildren();
  });

  byId('detail-close').addEventListener('click', closeDetail);
  byId('detail-previous').addEventListener('click', () => moveDetail(-1));
  byId('detail-next').addEventListener('click', () => moveDetail(1));
  detailAudio.addEventListener('click', () => {
    if (detailReading) stopAudio();
    else playDetailWord();
  });
  for (const button of detailActionButtons) {
    button.addEventListener('click', () => setDetailMenu(button.getAttribute('aria-expanded') === 'true' ? null : button));
  }
  hideDetailWord.addEventListener('change', () => {
    renderDetailHeading(detailEntry);
    renderNote(byId('detail-note'), detailEntry);
    setRowAudio(detailEntry, current?.id === detailEntry.id);
  });
  hideDetailMeaning.addEventListener('change', () => {
    detailMeaningPreference = hideDetailMeaning.checked;
    renderNote(byId('detail-note'), detailEntry);
    const senses = byId('detail-senses');
    renderSenses(senses, detailEntry);
    senses.scrollTop = 0;
  });
  autoplay.addEventListener('change', () => {
    playback.auto = autoplay.checked;
    storePlayback();
    if (playback.auto && !current) playDetailWord();
  });
  repeatInput.addEventListener('change', () => {
    const count = repeatInput.valueAsNumber;
    if (Number.isSafeInteger(count) && count > 0) playback.repeat = Math.min(5, count);
    repeatInput.value = String(playback.repeat);
    storePlayback();
  });
  rateInput.addEventListener('input', updatePlaybackRate);
  rateInput.addEventListener('change', storePlayback);

  let detailBackdropPressed = false;
  function outsideDetail(event) {
    const box = detailDialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right
      || event.clientY < box.top || event.clientY > box.bottom;
  }
  detailDialog.addEventListener('pointerdown', event => {
    detailBackdropPressed = event.target === detailDialog && outsideDetail(event);
  });
  detailDialog.addEventListener('click', event => {
    if (detailBackdropPressed && event.target === detailDialog && outsideDetail(event)) closeDetail();
    if (!detailActions.contains(event.target)) setDetailMenu(null);
    detailBackdropPressed = false;
  });

  function dismissDetailLayer(event) {
    const openMenu = detailActionButtons.find(button => button.getAttribute('aria-expanded') === 'true');
    if (openMenu) {
      event.preventDefault();
      setDetailMenu(null);
      openMenu.focus();
    } else if (cancelDetailEditor) {
      event.preventDefault();
      if (mayDiscardDraft()) cancelDetailEditor();
    }
  }
  detailDialog.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing && !event.defaultPrevented) {
      dismissDetailLayer(event);
      return;
    }
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey
      || event.shiftKey || cancelDetailEditor || detailActions.contains(event.target)) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      moveDetail(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  detailDialog.addEventListener('cancel', dismissDetailLayer);
  detailDialog.addEventListener('close', () => {
    setDetailMenu(null);
    stopAudio();
    cancelDetailEditor = null;
    detailEntry = null;
    detailEntries = [];
    document.documentElement.classList.remove('word-detail-open');
    const origin = rowAudio.get(detailOriginId)?.closest('tr')?.querySelector('.word-text');
    if (origin) {
      origin.focus({ preventScroll: true });
      if (detailScroll) window.scrollTo(detailScroll.x, detailScroll.y);
    } else search.focus();
    detailOriginId = null;
    detailScroll = null;
  });

  for (const { field, button } of columnToggles) {
    syncColumnUI(field);
    button.addEventListener('click', () => toggleColumnMask(field));
  }
  for (const btn of mobileMaskButtons) {
    btn.addEventListener('click', () => toggleColumnMask(btn.dataset.proxyToggle));
  }

  syncSearchScope();
  render();
  if (savedView?.chapter === activeChapter) {
    tableScroller.scrollTo(savedView.left || 0, savedView.top || 0);
    const entry = savedView.detail && visible.find(item => item.id === savedView.detail.id);
    if (entry) openDetail(entry, savedView.detail);
  }

  window.addEventListener('pagehide', event => {
    saveView();
    stopAudio();
    if (!event.persisted) zhAudio?.destroy?.();
  });
})();
