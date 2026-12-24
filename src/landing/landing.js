// === LANDING PAGE ===
// Reuses the app's namespace, i18n and theme modules. All copy and examples
// come from the embedded landing catalog (src/landing/i18n/*.json).

const SVG_NS = 'http://www.w3.org/2000/svg';

// Static, catalog-independent notice used when boot or an animation fails.
function showLandingError() {
  const box = document.getElementById('landing-error');
  if (box) box.hidden = false;
}

function installLandingErrorHandlers() {
  const box = document.getElementById('landing-error');
  const close = document.getElementById('landing-error-close');
  if (close && !close.__wired) {
    close.__wired = true;
    close.addEventListener('click', () => {
      if (box) box.hidden = true;
    });
  }
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  if (window.__landingErrorHandlersInstalled) return;
  window.__landingErrorHandlersInstalled = true;
  window.addEventListener('error', () => showLandingError());
  window.addEventListener('unhandledrejection', () => showLandingError());
}

function initLandingMenu() {
  const header = document.querySelector('.site-header');
  const toggle = document.getElementById('site-menu-toggle');
  const menu = document.getElementById('site-menu');
  if (!header || !toggle || !menu || header.__menuWired) return;
  header.__menuWired = true;

  const setOpen = (open) => {
    header.classList.toggle('site-header--menu-open', open);
    toggle.setAttribute('aria-expanded', String(open));
  };

  toggle.addEventListener('click', () => {
    setOpen(toggle.getAttribute('aria-expanded') !== 'true');
  });

  header.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && header.classList.contains('site-header--menu-open')) {
      setOpen(false);
      toggle.focus();
    }
  });

  menu.addEventListener('click', (event) => {
    const link = event.target && event.target.closest ? event.target.closest('a') : null;
    if (link) setOpen(false);
  });

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const desktop = window.matchMedia('(min-width: 1100px)');
    const closeOnDesktop = (event) => {
      if (event.matches) setOpen(false);
    };
    if (typeof desktop.addEventListener === 'function') desktop.addEventListener('change', closeOnDesktop);
    else if (typeof desktop.addListener === 'function') desktop.addListener(closeOnDesktop);
  }
}

function initLandingHeaderOffset() {
  const header = document.querySelector('.site-header');
  if (!header) return;
  const sync = () => {
    const sticky = typeof window.getComputedStyle === 'function'
      && window.getComputedStyle(header).position === 'sticky';
    const height = sticky ? Math.ceil(header.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--landing-header-offset', `${height}px`);
  };
  sync();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('resize', sync);
  }
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(sync).observe(header);
  }
}

function landingLookup(key) {
  const messages = getI18nMessages();
  let value = lookupI18nRaw(messages, getCurrentLocale(), key);
  if (value === undefined) value = lookupI18nRaw(messages, getDefaultLocale(), key);
  return value;
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createIcon(symbolId, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${symbolId}`);
  svg.appendChild(use);
  return svg;
}

function itemsFrom(key) {
  const value = landingLookup(key);
  return Array.isArray(value) ? value : [];
}

function renderInfoCards(containerId, key) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.replaceChildren();
  itemsFrom(key).forEach((item) => {
    const li = createEl('li', 'info-card');
    li.append(createEl('h3', '', item.title), createEl('p', '', item.text));
    container.appendChild(li);
  });
}

function renderTutorialSteps() {
  const container = document.getElementById('tutorial-steps');
  if (!container) return;
  container.replaceChildren();
  itemsFrom('tutorial.steps').forEach((step, index) => {
    const li = createEl('li', 'step-card');
    const num = createEl('span', 'step-card__num', String(index + 1).padStart(2, '0'));
    num.setAttribute('aria-hidden', 'true');
    li.append(num, createEl('h3', '', step.title), createEl('p', '', step.text));
    container.appendChild(li);
  });
}

function renderTutorialExample() {
  const list = document.getElementById('tutorial-phases');
  const punchline = document.getElementById('tutorial-punchline');
  const phases = itemsFrom('tutorial.example.phases');
  if (list) {
    list.replaceChildren();
    phases.forEach((phase, index) => {
      const isFinal = index === phases.length - 1;
      const li = createEl(
        'li',
        `phase-list__item${isFinal ? ' phase-list__item--final' : ''}`
      );
      const label = createEl(
        'span',
        'phase-list__label',
        isFinal ? t('tutorial.finalLabel') : t('tutorial.phaseLabel', { n: index })
      );
      const text = createEl(isFinal ? 'code' : 'span', 'phase-list__text', phase);
      li.append(label, text);
      list.appendChild(li);
    });
  }
  if (punchline) {
    punchline.textContent = landingLookup('tutorial.example.punchline') || '';
  }
}

function renderTutorialPrints() {
  const container = document.getElementById('tutorial-prints');
  if (!container) return;
  container.replaceChildren();
  const locale = getCurrentLocale();
  itemsFrom('tutorial.prints').forEach((print) => {
    const figure = createEl('figure', 'print');
    const img = document.createElement('img');
    img.src = `assets/${locale}/${print.asset}`;
    img.width = print.width;
    img.height = print.height;
    img.alt = print.alt || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    figure.append(img, createEl('figcaption', '', print.caption || ''));
    container.appendChild(figure);
  });
}

function renderSchedule() {
  const container = document.getElementById('learning-schedule');
  if (!container) return;
  container.replaceChildren();
  itemsFrom('learning.schedule').forEach((entry) => {
    const li = createEl('li', 'schedule__item');
    li.append(
      createEl('strong', 'schedule__days', entry.days),
      createEl('span', 'schedule__range', `${entry.from} → ${entry.to}`)
    );
    container.appendChild(li);
  });
}

function renderFaq() {
  const container = document.getElementById('faq-list');
  if (!container) return;
  container.replaceChildren();
  itemsFrom('faq.items').forEach((item) => {
    const details = createEl('details', 'faq-item');
    details.append(createEl('summary', '', item.q), createEl('p', '', item.a));
    container.appendChild(details);
  });
}

function renderHeroShot() {
  const img = document.getElementById('hero-shot');
  if (!img) return;
  const asset = landingLookup('hero.asset');
  if (asset) img.src = `assets/${getCurrentLocale()}/${asset}`;
}

// ---- Problem card: typing + validation animation ----

const problemController = (() => {
  let runId = 0;
  let hasAnimated = false;
  let observer = null;

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function setRowOk(row, ok) {
    row.dataset.ok = String(ok);
    const use = row.querySelector('.problem-row__icon use');
    if (use) use.setAttribute('href', ok ? '#i-check' : '#i-x');
  }

  function createRow() {
    const row = createEl('li', 'problem-row');
    const icon = createIcon('i-x', 'icon problem-row__icon');
    row.append(
      icon,
      createEl('code', 'problem-row__value'),
      createEl('span', 'problem-row__status'),
      createEl('span', 'problem-row__reason')
    );
    setRowOk(row, false);
    return row;
  }

  function fillRow(row, attempt) {
    row.hidden = false;
    setRowOk(row, !!attempt.ok);
    row.querySelector('.problem-row__value').textContent = attempt.value || '';
    row.querySelector('.problem-row__status').textContent = attempt.label || '';
    row.querySelector('.problem-row__reason').textContent = attempt.reason || '';
    row.querySelector('.problem-row__value').classList.remove('is-typing');
  }

  function fillAll() {
    const list = document.getElementById('problem-list');
    if (!list) return;
    const attempts = itemsFrom('problem.attempts');
    [...list.children].forEach((row, index) => {
      if (attempts[index]) fillRow(row, attempts[index]);
    });
  }

  function setReplayDisabled(disabled) {
    const button = document.getElementById('problem-replay');
    if (button) button.disabled = disabled;
  }

  function observe() {
    const card = document.getElementById('problem-card');
    if (!card) return;
    if (typeof IntersectionObserver !== 'function') {
      start();
      return;
    }
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        observer = null;
        start();
      }
    }, { threshold: 0.25 });
    observer.observe(card);
  }

  function start() {
    return animate().catch(showLandingError);
  }

  async function animate() {
    const id = ++runId;
    hasAnimated = true;
    const list = document.getElementById('problem-list');
    if (!list) return;
    const rows = [...list.children];
    const attempts = itemsFrom('problem.attempts');
    setReplayDisabled(true);

    if (prefersReducedMotion()) {
      fillAll();
      setReplayDisabled(false);
      return;
    }

    rows.forEach((row) => {
      row.hidden = true;
      setRowOk(row, false);
      row.querySelector('.problem-row__value').textContent = '';
      row.querySelector('.problem-row__status').textContent = '';
      row.querySelector('.problem-row__reason').textContent = '';
    });

    for (let i = 0; i < rows.length; i++) {
      if (id !== runId) return;
      const attempt = attempts[i];
      const row = rows[i];
      if (!attempt) continue;
      // The accepted attempt only turns green when its last character (the
      // missing symbol) is typed; until then it shares the previous failure.
      const previous = attempts[i - 1];
      const pendingFailure = attempt.ok && previous && !previous.ok ? previous : null;
      const statusEl = row.querySelector('.problem-row__status');
      const reasonEl = row.querySelector('.problem-row__reason');
      row.hidden = false;
      const valueEl = row.querySelector('.problem-row__value');
      valueEl.classList.add('is-typing');
      for (const char of attempt.value) {
        if (id !== runId) return;
        valueEl.textContent += char;
        if (pendingFailure && valueEl.textContent === pendingFailure.value
            && valueEl.textContent !== attempt.value) {
          statusEl.textContent = pendingFailure.label || '';
          reasonEl.textContent = pendingFailure.reason || '';
        }
        if (attempt.ok && valueEl.textContent === attempt.value) {
          setRowOk(row, true);
          statusEl.textContent = attempt.label || '';
          reasonEl.textContent = attempt.reason || '';
        }
        await sleep(48);
      }
      valueEl.classList.remove('is-typing');
      if (attempt.ok) {
        setRowOk(row, true);
        statusEl.textContent = attempt.label || '';
        reasonEl.textContent = attempt.reason || '';
      } else {
        await sleep(240);
        if (id !== runId) return;
        statusEl.textContent = attempt.label || '';
        reasonEl.textContent = attempt.reason || '';
      }
      await sleep(attempt.ok ? 440 : 520);
    }
    if (id === runId) setReplayDisabled(false);
  }

  function render() {
    const list = document.getElementById('problem-list');
    if (!list) return;
    runId++;
    list.replaceChildren();
    itemsFrom('problem.attempts').forEach(() => {
      const row = createRow();
      row.hidden = true;
      list.appendChild(row);
    });
    setReplayDisabled(false);

    if (prefersReducedMotion() || hasAnimated) {
      fillAll();
      if (prefersReducedMotion()) hasAnimated = true;
      return;
    }
    observe();
  }

  const replay = document.getElementById('problem-replay');
  if (replay) replay.addEventListener('click', () => start());

  return { render, start };
})();

function renderApp() {
  renderInfoCards('how-items', 'how.items');
  renderTutorialSteps();
  renderTutorialExample();
  renderTutorialPrints();
  renderInfoCards('learning-items', 'learning.items');
  renderSchedule();
  renderInfoCards('security-items', 'security.items');
  renderFaq();
  renderHeroShot();
  problemController.render();
}

async function initLanding() {
  installLandingErrorHandlers();
  try {
    initLandingMenu();
    initTheme();
    await initI18n();
    renderApp();
    initLandingHeaderOffset();
  } catch (err) {
    showLandingError();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initLanding().catch(showLandingError);
  });
} else {
  initLanding().catch(showLandingError);
}
