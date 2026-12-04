'use strict';

(() => {
  const site = new URL('./', window.location.href);
  const app = new URL('v30/', site);
  const web = site.protocol === 'file:'
    ? new URL('https://xiaolidawang-max.github.io/cijianwangzhanban/')
    : site;
  const studyPosition = 'wordspace.current-word.v3';
  const chapterPosition = 'wordspace.chapter-position.v1.';
  const sample = { id: 'glacier', chapter: 'geography', word: 'glacier' };
  const sampleMeaning = '冰川；冰河';
  const sampleImage = new URL('assets/home-glacier.webp', site).href;
  const sampleAudio = new URL('assets/home-glacier-pronunciation.mp3', site).href;
  const chineseAudio = window.CijianChineseAudio?.create({ endpoint: '' });
  const meaningStore = window.CijianSimpleMeaningsStore;
  const byId = id => document.getElementById(id);
  const chapterList = byId('chapter-list');
  const chapterSelect = byId('chapter-select');
  const chapterKicker = byId('chapter-kicker');
  const chapterTitle = byId('chapter-title');
  const chapterTotal = byId('chapter-total');
  const contentsCount = byId('contents-count');
  const bookTotal = byId('book-total');
  const entryPlate = byId('entry-plate');
  const entryChapterTag = byId('entry-chapter-tag');
  const position = byId('word-position');
  const progress = byId('chapter-progress');
  const headword = byId('headword');
  const entryCopy = headword.closest('.entry-copy');
  const phonetic = byId('phonetic');
  const meaning = byId('meaning');
  const definition = byId('definition');
  const image = byId('word-image');
  const pictureStatus = byId('picture-status');
  const pictureMessage = byId('picture-message');
  const retryPicture = byId('retry-picture');
  const listen = byId('listen');
  const listenLabel = listen.querySelector('.listen-label');
  const previous = byId('previous');
  const next = byId('next');
  const shuffleButton = byId('shuffle-word');
  const wordRibbon = byId('word-ribbon');
  const studyLink = byId('study-word');
  const chapterLink = byId('chapter-words');
  const status = byId('word-status');
  const audio = new Audio();
  audio.preload = 'none';

  const chapters = new Map();
  const words = new Map();
  const chapterButtons = new Map();
  const retriedPictures = new Map();
  const previewPositions = new Map(Object.entries(history.state?.previewPositions || {}));
  let chapter;
  let word = sample;
  let wordIndex = 0;
  let spokenMeaning = sampleMeaning;
  let courseNotice = '';
  let playRequest;

  if (site.protocol === 'file:') {
    document.querySelectorAll('[data-web-route]').forEach(link => {
      link.href = new URL(link.getAttribute('href'), web).href;
    });
  }

  function saved(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function textElement(tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function formatCount(count) {
    return count.toLocaleString('zh-CN');
  }

  function padTwo(value) {
    return String(value).padStart(2, '0');
  }

  function padThree(value) {
    return String(value).padStart(3, '0');
  }

  function mediaUrl(path) {
    return path ? new URL(path.replace(/^\//, ''), app).href : '';
  }

  function pictureSource(entry) {
    return entry.id === sample.id ? sampleImage : mediaUrl(entry.imageUrl);
  }

  function showStatus(message = '') {
    status.textContent = message || courseNotice;
  }

  function updateListenControl() {
    const paused = playRequest?.paused;
    const playing = Boolean(playRequest && !paused);
    listen.setAttribute('aria-pressed', String(playing));
    listen.setAttribute('aria-label', (playing ? '暂停 ' : paused ? '继续试听 ' : '试听 ') + word.word + ' 的发音');
    listenLabel.textContent = playing ? '暂停试听' : paused ? '继续试听' : '中英试听';
  }

  function stopListening() {
    const request = playRequest;
    playRequest = undefined;
    request?.controller.abort();
    audio.pause();
    updateListenControl();
  }

  function playClip(url, request) {
    const signal = request.controller.signal;
    if (signal.aborted) return Promise.resolve(false);
    return new Promise((resolve, reject) => {
      let finished = false;
      let attempt = 0;
      function finish(value, error) {
        if (finished) return;
        finished = true;
        request.resume = undefined;
        audio.removeEventListener('ended', ended);
        audio.removeEventListener('error', failed);
        signal.removeEventListener('abort', cancel);
        if (error) reject(error);
        else resolve(value);
      }
      function cancel() {
        finish(false);
      }
      function ended() {
        if (audio.ended) finish(true);
      }
      function failed() {
        if (audio.error) finish(false, new Error('音频加载失败'));
      }
      function start(resuming) {
        if (finished || request.paused) return;
        if (resuming && audio.ended) {
          finish(true);
          return;
        }
        const currentAttempt = ++attempt;
        function playFailed(error) {
          if (!request.paused && currentAttempt === attempt) finish(false, error);
        }
        try {
          Promise.resolve(audio.play()).catch(playFailed);
        } catch (error) {
          playFailed(error);
        }
      }
      signal.addEventListener('abort', cancel, { once: true });
      try {
        if (audio.src !== url || audio.error) audio.src = url;
        else audio.currentTime = 0;
        audio.addEventListener('ended', ended);
        audio.addEventListener('error', failed);
        request.resume = () => start(true);
        start(false);
      } catch (error) {
        finish(false, error);
      }
    });
  }

  async function toggleListening() {
    if (playRequest) {
      playRequest.paused = !playRequest.paused;
      if (playRequest.paused) audio.pause();
      else playRequest.resume?.();
      updateListenControl();
      return;
    }
    const controller = new AbortController();
    const request = { controller, paused: false };
    const currentWord = word;
    const currentMeaning = spokenMeaning;
    playRequest = request;
    showStatus();
    updateListenControl();
    try {
      if (currentWord.id === sample.id && currentMeaning === sampleMeaning) {
        await playClip(sampleAudio, request);
        return;
      }
      const english = chineseAudio?.englishUrl(currentWord) || mediaUrl(currentWord.audioUrl);
      const chinese = currentMeaning
        ? chineseAudio?.prepare(currentWord, currentMeaning).catch(() => null)
        : null;
      if (english && !await playClip(english, request)) return;
      if (controller.signal.aborted) return;
      const chineseUrl = await chinese;
      if (controller.signal.aborted) return;
      if (!chineseUrl) {
        showStatus(english ? '当前中文释义暂无对应录音。' : '这个单词暂无录音。');
        return;
      }
      await playClip(chineseUrl, request);
    } catch {
      if (!controller.signal.aborted) showStatus('录音暂时无法播放，请重试。');
    } finally {
      if (playRequest === request) {
        playRequest = undefined;
        updateListenControl();
      }
    }
  }

  function setLinks() {
    const study = new URL('v30/?section=study#preview-word', web);
    study.searchParams.set('word', word.id);
    studyLink.href = study.href;
    const table = new URL('vocabulary.html', site);
    table.searchParams.set('chapter', word.chapter);
    chapterLink.href = table.href;
  }

  function updateMeanings() {
    const reviewed = window.cijianChapterReview?.[word.id];
    const match = reviewed?.chapter === word.chapter && reviewed.word === word.word ? reviewed : null;
    const original = window.CijianContinuous?.selectCoreMeaning(match?.groups || [], word.meaningZh)
      || { pos: '', meaning: word.meaningZh || '' };
    const fallback = meaningStore?.courseDefault(word, original) || original;
    const groups = meaningStore?.getGroups(word)
      || [{ pos: fallback.pos, text: meaningStore?.get(word) ?? fallback.meaning }];
    spokenMeaning = groups.map(group => group.text.trim()).filter(Boolean).join('；');
    const parts = [];
    for (const group of groups) {
      if (!group.text) continue;
      const row = textElement('span', 'meaning-group', '');
      if (group.pos) row.append(textElement('span', 'pos', group.pos), ' ');
      const senses = textElement('span', 'sense-list', '');
      const segments = window.CijianContinuous?.glossSegments?.(group.text) ?? [group.text];
      for (const segment of segments) senses.append(textElement('span', 'sense', segment));
      row.append(senses);
      if (parts.length) parts.push(' ');
      parts.push(row);
    }
    meaning.replaceChildren(...(parts.length ? parts : ['暂无中文释义']));
    definition.textContent = match?.definitionEn || word.definitionEn || '暂无英文释义';
  }

  function fitHeadword() {
    const range = document.createRange();
    range.selectNodeContents(headword);
    const width = range.getBoundingClientRect().width;
    const fontSize = parseFloat(getComputedStyle(headword).fontSize);
    if (width > 0 && fontSize > 0) {
      headword.style.setProperty('--headword-ems', (width / fontSize + 0.04).toFixed(3));
    }
  }

  function updatePictureStatus() {
    const hasSource = image.hasAttribute('src');
    const ready = hasSource && image.complete && image.naturalWidth > 0 && image.currentSrc === image.src;
    const failed = hasSource && image.complete && !image.naturalWidth;
    image.hidden = !ready;
    pictureStatus.hidden = ready;
    retryPicture.hidden = !failed;
    let message = '';
    if (!hasSource) message = '暂无配图';
    else if (failed) message = '配图暂时无法载入';
    else if (!ready) message = '配图加载中…';
    pictureMessage.textContent = message;
  }

  function renderRibbon() {
    if (!wordRibbon || !chapter?.words?.length) return;
    const total = chapter.words.length;
    const count = Math.min(5, total);
    let start = Math.max(0, wordIndex - Math.floor(count / 2));
    if (start + count > total) start = Math.max(0, total - count);
    const frag = document.createDocumentFragment();
    for (let i = start; i < start + count; i++) {
      const item = chapter.words[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ribbon-pill';
      if (i === wordIndex) btn.setAttribute('aria-current', 'true');
      const num = textElement('span', 'ribbon-num', padThree(i + 1));
      const term = textElement('span', 'ribbon-term', item.word);
      term.lang = 'en';
      const reviewed = window.cijianChapterReview?.[item.id];
      const glossRaw = meaningStore?.get(item)
        || window.CijianContinuous?.selectCoreMeaning(reviewed?.groups || [], item.meaningZh)?.meaning
        || item.meaningZh || '';
      const gloss = textElement('span', 'ribbon-gloss', glossRaw.split(/[；;]/)[0] || '');
      btn.append(num, term, gloss);
      btn.addEventListener('click', () => {
        if (i === wordIndex) return;
        renderWord(i);
        rememberPreview();
      });
      frag.append(btn);
    }
    wordRibbon.replaceChildren(frag);
    wordRibbon.hidden = false;
  }

  function renderWord(index) {
    if (!chapter?.words[index]) return;
    stopListening();
    wordIndex = index;
    word = chapter.words[index];
    headword.textContent = word.word;
    fitHeadword();
    phonetic.textContent = word.ipa || '';
    if (entryPlate) entryPlate.textContent = 'No. ' + padThree(index + 1);
    if (entryChapterTag) entryChapterTag.textContent = chapter.theme || chapter.title;
    position.textContent = (index + 1) + ' / ' + chapter.words.length;
    progress.max = chapter.words.length;
    progress.value = index + 1;
    previous.disabled = index === 0;
    next.disabled = index === chapter.words.length - 1;
    const source = pictureSource(word);
    const src = retriedPictures.get(source) || source;
    image.alt = word.id === sample.id ? '冰川沿山谷延伸' : word.imageAlt || word.word + ' 插画';
    if (!src) image.removeAttribute('src');
    else if (image.src !== src) image.src = src;
    updatePictureStatus();
    updateMeanings();
    renderRibbon();
    entryCopy.scrollTop = 0;
    setLinks();
    showStatus();
    updateListenControl();
  }

  function stepWord(direction, trigger) {
    if (!chapter?.words[wordIndex + direction]) return;
    renderWord(wordIndex + direction);
    rememberPreview();
    if (trigger === previous || trigger === next) {
      const control = trigger.disabled ? (trigger === previous ? next : previous) : trigger;
      if (control !== trigger) control.focus({ preventScroll: true });
      control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    } else if (headword.getBoundingClientRect().top < 0) {
      entryCopy.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }

  function rememberPreview() {
    previewPositions.set(chapter.id, word.id);
    const url = new URL(location.href);
    url.searchParams.set('word', word.id);
    history.replaceState({ ...history.state, previewPositions: Object.fromEntries(previewPositions) }, '', url);
  }

  function selectChapter(id, preferredWordId) {
    const selected = chapters.get(id);
    if (!selected || selected === chapter) return;
    chapterButtons.get(chapter?.id)?.removeAttribute('aria-current');
    chapter = selected;
    const button = chapterButtons.get(id);
    button.setAttribute('aria-current', 'true');
    chapterSelect.value = id;
    if (chapterKicker) chapterKicker.textContent = 'Chapter ' + padTwo(selected.index);
    chapterTitle.textContent = selected.theme || selected.title;
    chapterTotal.textContent = formatCount(selected.words.length) + ' 词';
    const stored = saved(chapterPosition + encodeURIComponent(id)) || saved(studyPosition);
    const requested = preferredWordId || previewPositions.get(id) || stored;
    renderWord(Math.max(0, selected.words.findIndex(entry => entry.id === requested)));
    if (preferredWordId) previewPositions.set(id, word.id);
    else rememberPreview();
    if (chapterList.clientHeight) {
      const viewport = chapterList.getBoundingClientRect();
      const row = button.getBoundingClientRect();
      if (row.bottom > viewport.bottom) chapterList.scrollTop += row.bottom - viewport.bottom;
      else if (row.top < viewport.top) chapterList.scrollTop += row.top - viewport.top;
    }
  }

  function loadChapters(course) {
    if (!Array.isArray(course?.chapters) || !Array.isArray(course?.words)) {
      throw new Error('词库格式无效');
    }
    for (const item of course.chapters) {
      chapters.set(item.id, { id: item.id, theme: item.name || '', en: item.en || '', words: [] });
    }
    for (const entry of course.words) {
      const currentChapter = chapters.get(entry.chapter);
      if (!currentChapter || entry.archived || typeof entry.id !== 'string' || typeof entry.word !== 'string') continue;
      currentChapter.words.push(entry);
      words.set(entry.id, entry);
    }
    const directory = document.createDocumentFragment();
    const options = document.createDocumentFragment();
    let index = 0;
    for (const item of chapters.values()) {
      item.index = ++index;
      item.title = 'Chapter ' + padTwo(index);
      const displayLabel = item.theme || item.title;
      const button = textElement('button', 'chapter-button', '');
      button.type = 'button';
      button.disabled = !item.words.length;
      button.dataset.chapter = item.id;
      const num = textElement('span', 'chapter-index', padTwo(index));
      const name = textElement('span', 'chapter-name', displayLabel);
      const count = textElement('span', 'chapter-count', formatCount(item.words.length));
      button.append(num, name, count);
      button.addEventListener('click', () => selectChapter(item.id));
      chapterButtons.set(item.id, button);
      directory.append(button);

      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = padTwo(index) + ' · ' + displayLabel + ' (' + item.words.length + ' 词)';
      option.disabled = button.disabled;
      options.append(option);
    }
    const linkedWord = new URLSearchParams(window.location.search).get('word');
    const explicit = linkedWord ? words.get(linkedWord) : null;
    const start = explicit || words.get(saved(studyPosition)) || words.get(sample.id) || words.values().next().value;
    if (!start) throw new Error('暂无单词可显示');
    bookTotal.textContent = chapters.size + ' 章 · ' + formatCount(words.size) + ' 词';
    if (contentsCount) contentsCount.textContent = chapters.size + ' 章';
    chapterList.replaceChildren(directory);
    chapterSelect.replaceChildren(options);
    chapterSelect.disabled = false;
    selectChapter(start.chapter, explicit ? explicit.id : start.id);
  }

  async function initialize() {
    if (site.protocol === 'file:') {
      courseNotice = '当前为本地样例。通过网站打开即可切换章节。';
      showStatus();
      return;
    }
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort(), 10000);
    try {
      const response = await fetch(new URL('course.json?v=jenny-20261116', app), { signal: request.signal });
      if (!response.ok) throw new Error('词库未能载入');
      const data = await response.json();
      loadChapters(data.course);
    } catch {
      courseNotice = '词库暂时未能载入。当前可试听样例，也可刷新页面重试。';
      showStatus();
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function pickRandomWord() {
    const all = Array.from(words.values());
    if (all.length < 2) return;
    let candidate = word;
    for (let tries = 0; tries < 6 && candidate.id === word.id; tries++) {
      candidate = all[Math.floor(Math.random() * all.length)];
    }
    if (candidate.chapter !== chapter?.id) {
      selectChapter(candidate.chapter, candidate.id);
      rememberPreview();
    } else {
      const idx = chapter.words.findIndex(w => w.id === candidate.id);
      if (idx >= 0) {
        renderWord(idx);
        rememberPreview();
      }
    }
  }

  chapterSelect.addEventListener('change', () => selectChapter(chapterSelect.value));
  previous.addEventListener('click', () => stepWord(-1, previous));
  next.addEventListener('click', () => stepWord(1, next));
  shuffleButton?.addEventListener('click', pickRandomWord);

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const button = event.key === 'ArrowLeft' ? previous : next;
      if (button.disabled) return;
      event.preventDefault();
      stepWord(button === previous ? -1 : 1, event.target);
    } else if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
      event.preventDefault();
      toggleListening();
    } else if ((event.key === 'r' || event.key === 'R') && tag !== 'BUTTON' && tag !== 'A') {
      event.preventDefault();
      pickRandomWord();
    }
  });

  listen.addEventListener('click', toggleListening);
  image.addEventListener('load', updatePictureStatus);
  image.addEventListener('error', updatePictureStatus);
  retryPicture.addEventListener('click', () => {
    const retryUrl = new URL(image.src);
    if (retryUrl.origin === site.origin && /^https?:$/.test(retryUrl.protocol)) {
      retryUrl.searchParams.set('retry', String(Date.now()));
      retriedPictures.set(pictureSource(word), retryUrl.href);
    }
    image.src = retryUrl.href;
    updatePictureStatus();
  });
  updatePictureStatus();
  window.addEventListener('pagehide', stopListening);
  meaningStore?.subscribe(() => {
    if (!chapter) return;
    stopListening();
    updateMeanings();
    showStatus();
  });
  updateListenControl();
  setLinks();
  fitHeadword();
  document.fonts?.ready.then(fitHeadword);
  initialize();
})();
