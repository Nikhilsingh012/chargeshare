import { useEffect } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Sets up Lenis smooth scrolling + GSAP ScrollTrigger for the cinematic
 * landing page. Cleans up correctly on unmount. Respects reduced-motion.
 */
export function useCinematicScroll(rootRef: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    if (prefersReducedMotion()) {
      root.querySelectorAll<HTMLElement>('[data-cinematic]').forEach((el) => {
        el.style.opacity = '1';
        el.style.transform = 'none';
      });
      return;
    }

    const lenis = new Lenis({
      duration: 1.1,
      smoothWheel: true,
      wheelMultiplier: 0.9,
    });

    lenis.on('scroll', ScrollTrigger.update);
    const raf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      // Hero timeline — content lifts + fades, bg slowly scales as you scroll.
      const heroTl = gsap.timeline({
        scrollTrigger: {
          trigger: root.querySelector('.cine-hero'),
          start: 'top top',
          end: 'bottom top',
          scrub: 1,
          pin: false,
        },
      });
      heroTl
        .to(root.querySelectorAll('.cine-hero [data-cinematic]'), {
          yPercent: -16,
          opacity: 0,
          stagger: 0.06,
          ease: 'power1.in',
        })
        .to(root.querySelector('.cine-hero-bg'), {
          scale: 1.1,
          ease: 'none',
        }, 0);

      // Generic scroll-in reveals below the fold.
      root.querySelectorAll<HTMLElement>('[data-cinematic]').forEach((el) => {
        if (el.closest('.cine-hero')) return;
        gsap.from(el, {
          y: 52,
          opacity: 0,
          duration: 1,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: el,
            start: 'top 86%',
            toggleActions: 'play none none none',
          },
        });
      });

      // Charger rows stagger in.
      const rows = root.querySelectorAll('.cine-charger-row');
      if (rows.length) {
        gsap.from(rows, {
          y: 40,
          opacity: 0,
          duration: 0.8,
          stagger: 0.08,
          ease: 'power2.out',
          scrollTrigger: {
            trigger: root.querySelector('.cine-chargers-list'),
            start: 'top 82%',
          },
        });
      }

      ScrollTrigger.refresh();
    }, root);

    return () => {
      ctx.revert();
      lenis.destroy();
      gsap.ticker.remove(raf);
    };
  }, [rootRef]);
}