import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Flip } from 'gsap/Flip';

// Реєструємо плагіни один раз для всього сайту.
gsap.registerPlugin(ScrollTrigger, Flip);

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Запускає анімації секції після прелоадера.
 * Повертає функцію очищення (kill ScrollTriggers / tweens контексту).
 */
export function onReady(setup: () => void) {
  const run = () => {
    const ctx = gsap.context(setup);
    window.addEventListener('pagehide', () => ctx.revert(), { once: true });
  };
  if (document.documentElement.dataset.ready === 'true') run();
  else document.addEventListener('site:ready', run, { once: true });
}

/* ---------- Плавна поява блоків при скролі ----------
   [data-reveal]            — окремий блок: зсув 30px знизу, прозорість 0 → 1, 0.6 с
   [data-reveal-stagger] > * — елементи групи (картки) з'являються по черзі із затримкою 0.1 с
   При prefers-reduced-motion нічого не анімується, усе видно одразу. */
export const REVEAL = { y: 30, duration: 0.6, stagger: 0.1, ease: 'power2.out', start: 'top 88%' };

export function initReveals(scope: ParentNode = document) {
  if (prefersReducedMotion()) return;

  gsap.utils.toArray<HTMLElement>(scope.querySelectorAll('[data-reveal]')).forEach((el) => {
    gsap.fromTo(
      el,
      { y: REVEAL.y, opacity: 0 },
      {
        y: 0,
        opacity: 1,
        duration: REVEAL.duration,
        ease: REVEAL.ease,
        clearProps: 'transform',
        scrollTrigger: { trigger: el, start: REVEAL.start, once: true },
      },
    );
  });

  const items = gsap.utils.toArray<HTMLElement>(scope.querySelectorAll('[data-reveal-stagger] > *'));
  if (!items.length) return;
  gsap.set(items, { y: REVEAL.y, opacity: 0 });
  ScrollTrigger.batch(items, {
    start: REVEAL.start,
    once: true,
    onEnter: (batch) =>
      gsap.to(batch, {
        y: 0,
        opacity: 1,
        duration: REVEAL.duration,
        ease: REVEAL.ease,
        stagger: REVEAL.stagger,
        clearProps: 'transform',
      }),
  });
}

export { gsap, ScrollTrigger, Flip };
