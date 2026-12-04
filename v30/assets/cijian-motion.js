'use strict';

(() => {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return;

  function whenGsap(callback) {
    if (window.gsap) {
      callback(window.gsap);
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      if (window.gsap) {
        window.clearInterval(timer);
        callback(window.gsap);
      } else if (++tries > 40) {
        window.clearInterval(timer);
      }
    }, 50);
  }

  whenGsap(gsap => {
    if (window.Flip) {
      try { gsap.registerPlugin(window.Flip); } catch (_) {}
    }

    let wordTl = null;

    // 1. Home Showcase Entrance + Directional Word-Turn Choreography
    const homeEntry = document.querySelector('main.book .entry');
    if (homeEntry) {
      const intro = gsap.timeline({ defaults: { duration: 0.56, ease: 'power3.out' } });
      intro
        .addLabel('stage', 0)
        .from('.contents', { opacity: 0, x: -12, clearProps: 'transform,opacity' }, 'stage')
        .from('.reading .chapter-heading', { opacity: 0, y: 10, clearProps: 'transform,opacity' }, 'stage+=0.05')
        .from('.entry', { opacity: 0, y: 16, scale: 0.992, clearProps: 'transform,opacity' }, 'stage+=0.08')
        .addLabel('copy', '-=0.34')
        .from('.entry-copy > *', { opacity: 0, y: 10, stagger: 0.05, clearProps: 'transform,opacity' }, 'copy');

      let lastDirection = 1;
      document.getElementById('previous')?.addEventListener('click', () => { lastDirection = -1; });
      document.getElementById('next')?.addEventListener('click', () => { lastDirection = 1; });
      document.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') lastDirection = -1;
        else if (e.key === 'ArrowRight') lastDirection = 1;
      });

      const headword = document.getElementById('headword');
      const artImg = document.getElementById('word-image');
      if (headword) {
        let initialized = false;
        const observer = new MutationObserver(() => {
          if (!initialized) { initialized = true; return; }
          if (wordTl) wordTl.kill();
          const dx = lastDirection * 14;
          const targets = [
            document.getElementById('entry-plate'),
            headword,
            document.getElementById('phonetic'),
            document.getElementById('meaning'),
            document.getElementById('definition')
          ].filter(Boolean);
          wordTl = gsap.timeline({ defaults: { duration: 0.36, ease: 'power3.out' } });
          wordTl
            .addLabel('turn', 0)
            .fromTo(targets,
              { opacity: 0, x: dx },
              { opacity: 1, x: 0, stagger: 0.032, clearProps: 'transform,opacity' },
              'turn'
            );
          if (artImg) {
            wordTl.fromTo(artImg,
              { opacity: 0.65, scale: 1.045 },
              { opacity: 1, scale: 1, duration: 0.52, ease: 'power2.out', clearProps: 'transform,opacity' },
              'turn'
            );
          }
        });
        observer.observe(headword, { childList: true, characterData: true, subtree: true });
      }
      return;
    }

    // 2. Vocabulary Lookup Choreography
    const vocabBody = document.getElementById('words');
    if (vocabBody) {
      const intro = gsap.timeline({ defaults: { duration: 0.45, ease: 'power3.out' } });
      intro
        .addLabel('chrome', 0)
        .from('.chapter-directory', { opacity: 0, x: -10, clearProps: 'transform,opacity' }, 'chrome')
        .from('.toolbar, .table-scroller', { opacity: 0, y: 12, stagger: 0.05, clearProps: 'transform,opacity' }, 'chrome+=0.05');

      let tableTl = null;
      const rowObserver = new MutationObserver(() => {
        const rows = Array.from(vocabBody.children).slice(0, 14);
        if (!rows.length) return;
        if (tableTl) tableTl.kill();
        tableTl = gsap.timeline({ defaults: { duration: 0.28, ease: 'power2.out' } });
        tableTl.fromTo(rows,
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, stagger: 0.014, clearProps: 'transform,opacity' }
        );
      });
      rowObserver.observe(vocabBody, { childList: true });

      const detailDialog = document.getElementById('word-detail');
      if (detailDialog) {
        const dialogObserver = new MutationObserver(() => {
          if (detailDialog.open) {
            gsap.fromTo(detailDialog,
              { opacity: 0, y: 14, scale: 0.98 },
              { opacity: 1, y: 0, scale: 1, duration: 0.3, ease: 'power3.out', clearProps: 'transform,opacity' }
            );
          }
        });
        dialogObserver.observe(detailDialog, { attributes: true, attributeFilter: ['open'] });
      }
      return;
    }

    // 3. V30 SPA Study, Chapters, Continuous & Library Choreography
    const root = document.getElementById('root');
    if (!root) return;

    let lastStudyWord = '';
    let lastContinuousWord = '';
    let v30Tl = null;

    const animateCard = (selector, opts = {}) => {
      const nodes = root.querySelectorAll(selector);
      if (!nodes.length) return;
      if (v30Tl) v30Tl.kill();
      v30Tl = gsap.timeline({ defaults: { duration: opts.duration || 0.36, ease: 'power3.out' } });
      v30Tl.fromTo(nodes,
        { opacity: 0, y: opts.y ?? 10 },
        { opacity: 1, y: 0, stagger: opts.stagger ?? 0.03, clearProps: 'transform,opacity' }
      );
    };

    const spaObserver = new MutationObserver(() => {
      const studyHeading = root.querySelector('.st-lexeme .st-word-title h2');
      if (studyHeading) {
        const current = studyHeading.textContent?.trim() || '';
        if (current && current !== lastStudyWord) {
          lastStudyWord = current;
          animateCard('.st-lexeme > *, .st-illustration, .wc-context > *', { duration: 0.34, y: 8, stagger: 0.025 });
        }
      } else {
        lastStudyWord = '';
      }

      const ccBody = root.querySelector('.cc-player-body[data-word-id]');
      if (ccBody) {
        const wordId = ccBody.getAttribute('data-word-id') || '';
        if (wordId && wordId !== lastContinuousWord) {
          lastContinuousWord = wordId;
          animateCard('.cw-card-copy > *, .cc-player-body .cc-picture', { duration: 0.32, y: 8, stagger: 0.025 });
        }
      } else {
        lastContinuousWord = '';
      }
    });
    spaObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-word-id'] });
  });
})();
