/* ══════════════════════════════════════════════════════════════════════════
   PORTFOLIO — INTERACTION LAYER
   ──────────────────────────────────────────────────────────────────────────
     01  Utilities (scroll lock, focus trap)
     02  Header: scrolled state, progress hairline, active nav link
     03  Mobile menu
     04  Scroll reveal
     05  Project filter
     06  Dialogs (bottom sheet on mobile, centred on desktop)
     07  Contact form (Formspree over fetch, with a no-JS fallback)
     08  Hero photo loading + fallback
     09  Footer year

   Smooth scrolling is handled by CSS (`scroll-behavior` + `scroll-padding-top`),
   which means it automatically respects prefers-reduced-motion.
   ══════════════════════════════════════════════════════════════════════════ */

(function () {
  'use strict';

  var $  = function (s, c) { return (c || document).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };


  /* ═══ 01 · UTILITIES ═══════════════════════════════════════════════ */

  /* One shared lock: the menu and a dialog can never fight over the body. */
  var lockCount = 0;

  function lockScroll() {
    if (lockCount++ > 0) return;
    var gap = window.innerWidth - document.documentElement.clientWidth;
    if (gap > 0) document.body.style.paddingRight = gap + 'px';
    document.body.classList.add('is-locked');
  }

  function unlockScroll() {
    if (lockCount === 0) return;
    if (--lockCount > 0) return;
    document.body.classList.remove('is-locked');
    document.body.style.paddingRight = '';
  }

  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), ' +
                  'textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function focusablesIn(root) {
    return $$(FOCUSABLE, root).filter(function (el) {
      return el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement;
    });
  }

  /* Keeps Tab inside an open overlay. */
  function trapTab(e, root) {
    if (e.key !== 'Tab') return;
    var items = focusablesIn(root);
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];

    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault(); first.focus();
    }
  }


  /* ═══ 02 · HEADER ══════════════════════════════════════════════════ */

  var hdr = $('#hdr');
  var progress = $('#hdr-progress');
  var navLinks = $$('.nav-list a');
  var sections = navLinks
    .map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); })
    .filter(Boolean);

  var ticking = false;

  function onScrollFrame() {
    ticking = false;
    var y = window.scrollY || window.pageYOffset;

    if (hdr) hdr.classList.toggle('is-scrolled', y > 24);

    if (progress) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var p = max > 0 ? Math.min(y / max, 1) : 0;
      progress.style.transform = 'scaleX(' + p + ')';
    }

    /* Active link: the last section whose top has passed the header line */
    var line = y + (hdr ? hdr.offsetHeight : 0) + 120;
    var currentId = '';
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].offsetTop <= line) currentId = sections[i].id;
    }
    /* At the very bottom, the final section always wins */
    if (window.innerHeight + y >= document.documentElement.scrollHeight - 4 && sections.length) {
      currentId = sections[sections.length - 1].id;
    }

    navLinks.forEach(function (a) {
      a.classList.toggle('is-active', a.getAttribute('href') === '#' + currentId);
    });
  }

  function onScroll() {
    if (!ticking) { ticking = true; requestAnimationFrame(onScrollFrame); }
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScrollFrame();


  /* ═══ 03 · MOBILE MENU ═════════════════════════════════════════════ */

  var burger = $('#burger');
  var mnav = $('#mnav');
  var mnavScrim = $('#mnav-scrim');
  var mnavClose = $('#mnav-close');
  var menuOpen = false;

  function openMenu() {
    if (menuOpen || !mnav) return;
    menuOpen = true;
    mnav.classList.add('is-open');
    mnav.setAttribute('aria-hidden', 'false');
    if (mnavScrim) mnavScrim.classList.add('is-open');
    if (burger) { burger.classList.add('is-open'); burger.setAttribute('aria-expanded', 'true'); burger.setAttribute('aria-label', 'Close menu'); }
    lockScroll();
    if (mnavClose) mnavClose.focus();
  }

  function closeMenu(returnFocus) {
    if (!menuOpen || !mnav) return;
    menuOpen = false;
    mnav.classList.remove('is-open');
    mnav.setAttribute('aria-hidden', 'true');
    if (mnavScrim) mnavScrim.classList.remove('is-open');
    if (burger) { burger.classList.remove('is-open'); burger.setAttribute('aria-expanded', 'false'); burger.setAttribute('aria-label', 'Open menu'); }
    unlockScroll();
    if (returnFocus && burger) burger.focus();
  }

  if (burger) burger.addEventListener('click', function () { menuOpen ? closeMenu(true) : openMenu(); });
  if (mnavClose) mnavClose.addEventListener('click', function () { closeMenu(true); });
  if (mnavScrim) mnavScrim.addEventListener('click', function () { closeMenu(false); });
  $$('.mnav-list a').forEach(function (a) {
    a.addEventListener('click', function () { closeMenu(false); });
  });

  /* A resize past the desktop breakpoint should never strand the drawer open */
  window.addEventListener('resize', function () {
    if (menuOpen && window.innerWidth >= 900) closeMenu(false);
  }, { passive: true });


  /* ═══ 04 · SCROLL REVEAL ═══════════════════════════════════════════ */

  var revealEls = $$('.reveal');

  if ('IntersectionObserver' in window) {
    var revealObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        revealObserver.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -60px 0px' });

    revealEls.forEach(function (el) { revealObserver.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('is-in'); });
  }


  /* ═══ 05 · PROJECT FILTER ══════════════════════════════════════════ */

  var filters = $$('.filter');
  var pcards = $$('.pcard');
  var filterStatus = $('#filter-status');

  filters.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var want = btn.dataset.filter;

      filters.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });

      var shown = 0;
      pcards.forEach(function (card) {
        var cats = (card.dataset.cat || '').split(/\s+/);
        var match = want === 'all' || cats.indexOf(want) !== -1;
        card.classList.toggle('is-filtered', !match);
        if (match) shown++;
      });

      if (filterStatus) {
        filterStatus.textContent = shown + (shown === 1 ? ' project' : ' projects') +
          ' shown for ' + btn.textContent.trim() + '.';
      }
    });
  });


  /* ═══ 06 · DIALOGS ═════════════════════════════════════════════════ */

  var openDialog = null;
  var lastTrigger = null;

  function showDialog(id, trigger) {
    var dlg = document.getElementById('dlg-' + id);
    if (!dlg || openDialog) return;

    openDialog = dlg;
    lastTrigger = trigger || null;

    /* Dialog imagery is fetched on first open, not on page load. `loading`
       ="lazy" does not help here: the dialogs are position:fixed over the
       viewport, so the browser considers them visible and downloads every
       screenshot before the visitor has opened anything. */
    $$('img[data-src]', dlg).forEach(function (img) {
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
    });

    dlg.classList.add('is-open');
    lockScroll();

    var body = $('.dlg-body', dlg);
    if (body) body.scrollTop = 0;

    /* Two frames: the first applies the class, the second runs after style
       and layout, by which point the sheet is visible and focusable. A
       single frame lands while it is still visibility:hidden and focus()
       silently does nothing. */
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        var closeBtn = $('.dlg-close', dlg);
        if (closeBtn) closeBtn.focus();
      });
    });
  }

  function hideDialog() {
    if (!openDialog) return;
    openDialog.classList.remove('is-open');
    openDialog = null;
    unlockScroll();
    if (lastTrigger) { lastTrigger.focus(); lastTrigger = null; }
  }

  $$('[data-dialog]').forEach(function (btn) {
    btn.addEventListener('click', function () { showDialog(btn.dataset.dialog, btn); });
  });

  $$('.dlg-scrim').forEach(function (scrim) {
    /* Click on the backdrop only — never on the sheet itself */
    scrim.addEventListener('click', function (e) { if (e.target === scrim) hideDialog(); });
    $$('[data-close]', scrim).forEach(function (btn) {
      btn.addEventListener('click', hideDialog);
    });
  });

  /* Escape and focus containment, for whichever overlay is on top */
  document.addEventListener('keydown', function (e) {
    if (openDialog) {
      if (e.key === 'Escape') { e.preventDefault(); hideDialog(); }
      else trapTab(e, openDialog);
      return;
    }
    if (menuOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
      else trapTab(e, mnav);
    }
  });

  /* Backwards compatible with the previous inline onclick API */
  window.openModal = function (id) { showDialog(id, null); };
  window.closeModal = function () { hideDialog(); };


  /* ═══ 07 · CONTACT FORM ════════════════════════════════════════════
     Progressive enhancement: the form posts natively to Formspree without
     JavaScript. With JavaScript it submits over fetch and reports inline.
     ═════════════════════════════════════════════════════════════════ */

  var form = $('#contact-form');
  var status = $('#form-status');

  if (form && window.fetch) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();

      var btn = $('button[type="submit"]', form);
      var original = btn ? btn.textContent : '';

      if (status) { status.textContent = 'Sending…'; status.className = 'form-status'; }
      if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }

      fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' }
      })
        .then(function (res) {
          if (!res.ok) throw new Error('Request failed');
          form.reset();
          if (status) {
            status.textContent = 'Message sent — thank you. I’ll get back to you soon.';
            status.className = 'form-status is-ok';
          }
        })
        .catch(function () {
          if (status) {
            status.textContent = 'Something went wrong. Please email almasriamr1@gmail.com directly.';
            status.className = 'form-status is-err';
          }
        })
        .then(function () {
          if (btn) { btn.disabled = false; btn.textContent = original; }
        });
    });
  }


  /* ═══ 08 · HERO PHOTO ══════════════════════════════════════════════
     The initials placeholder sits over the photo until the file is
     confirmed loaded, so a missing image never shows a broken icon.
     ═════════════════════════════════════════════════════════════════ */

  $$('.hero-photo').forEach(function (img) {
    var fallback = document.getElementById(img.dataset.fallback);

    var succeed = function () {
      img.classList.add('is-loaded');
      if (fallback) fallback.hidden = true;
    };
    var fail = function () {
      img.classList.add('img-failed');
      if (fallback) fallback.hidden = false;
    };

    if (img.complete) {
      img.naturalWidth > 0 ? succeed() : fail();
    } else {
      img.addEventListener('load', succeed);
      img.addEventListener('error', fail);
    }
  });


  /* ═══ 09 · FOOTER YEAR ═════════════════════════════════════════════ */

  var yearEl = $('#footer-year');
  if (yearEl) yearEl.textContent = '© ' + new Date().getFullYear() + ' Amr El Masri';

})();
