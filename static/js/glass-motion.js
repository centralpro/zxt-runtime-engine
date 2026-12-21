/** Event-driven motion: no continuous RAF loop, no scroll hijacking. */
(() => {
  const root = document.documentElement;
  const hero = document.querySelector('.landscape-hero');
  if (!hero) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const toggle = document.querySelector('[data-motion-toggle]');
  let paused = false;
  try { paused = localStorage.getItem('zxt:motion') === 'paused'; } catch (_) {}
  let frame = 0, heroVisible = true;
  const enabled = () => !paused && !reduce.matches;
  function update() {
    frame = 0;
    const progress = enabled() ? Math.min(1, Math.max(0, -hero.getBoundingClientRect().top / hero.offsetHeight)) : 0;
    hero.style.setProperty('--scroll-shift', `${progress * 100}px`);
    hero.style.setProperty('--scroll-scale', String(1.04 + progress * .045));
    document.body.classList.toggle('has-scrolled', scrollY > 48);
  }
  function requestUpdate() { if (!frame && !document.hidden) frame = requestAnimationFrame(update); }
  function sync() {
    root.classList.toggle('motion-paused', !enabled());
    toggle.setAttribute('aria-pressed', String(!enabled()));
    toggle.textContent = reduce.matches ? '已减少动态效果' : paused ? '开启动效' : '暂停动效';
    toggle.disabled = reduce.matches;
    document.querySelectorAll('[data-tilt]').forEach(el => {
      el.style.removeProperty('--tilt-x'); el.style.removeProperty('--tilt-y');
    });
    hero.style.setProperty('--pointer-x', '0px');
    hero.style.setProperty('--pointer-y', '0px');
    requestUpdate();
  }
  toggle.addEventListener('click', () => {
    paused = !paused;
    try { localStorage.setItem('zxt:motion', paused ? 'paused' : 'on'); } catch (_) {}
    sync();
  });
  reduce.addEventListener('change', sync);
  window.addEventListener('scroll', requestUpdate, { passive: true });
  window.addEventListener('resize', requestUpdate, { passive: true });
  document.addEventListener('visibilitychange', requestUpdate);
  hero.addEventListener('pointermove', event => {
    if (!enabled() || !fine.matches || !heroVisible) return;
    const bounds = hero.getBoundingClientRect();
    hero.style.setProperty('--pointer-x', `${((event.clientX - bounds.left) / bounds.width - .5) * 18}px`);
    hero.style.setProperty('--pointer-y', `${((event.clientY - bounds.top) / bounds.height - .5) * 12}px`);
  }, { passive: true });
  hero.addEventListener('pointerleave', () => {
    hero.style.setProperty('--pointer-x', '0px'); hero.style.setProperty('--pointer-y', '0px');
  });
  document.querySelectorAll('[data-tilt]').forEach(el => {
    el.addEventListener('pointermove', event => {
      if (!enabled() || !fine.matches) return;
      const box = el.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
      el.style.setProperty('--tilt-x', `${(y - .5) * -4}deg`);
      el.style.setProperty('--tilt-y', `${(x - .5) * 4}deg`);
      el.style.setProperty('--shine-x', `${x * 100}%`);
      el.style.setProperty('--shine-y', `${y * 100}%`);
    }, { passive: true });
    el.addEventListener('pointerleave', () => {
      el.style.setProperty('--tilt-x', '0deg'); el.style.setProperty('--tilt-y', '0deg');
    });
  });
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible'); observer.unobserve(entry.target);
      }
    }), { threshold: .08 });
    document.querySelectorAll('[data-reveal]').forEach(el => {
      // Only hide below-the-fold content, and always expose it when motion is off.
      if (el.getBoundingClientRect().top > innerHeight && enabled()) el.classList.add('will-reveal');
      observer.observe(el);
    });
    new IntersectionObserver(([entry]) => { heroVisible = entry.isIntersecting; hero.classList.toggle('is-offscreen', !heroVisible); }).observe(hero);
  }
  sync();
})();
