import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

type RevealProps = {
  children: ReactNode;
  /** Extra classes, e.g. "how-steps reveal-stagger" */
  className?: string;
  /** Extra delay in ms for single-element reveals */
  delay?: number;
  /** Render as a section instead of a div */
  as?: 'div' | 'section';
  style?: CSSProperties;
};

/**
 * Fades content up once it scrolls into view (IntersectionObserver, fires once).
 * Add "reveal-stagger" to cascade direct children with incremental delays.
 */
export default function Reveal({ children, className = '', delay = 0, as = 'div', style }: RevealProps) {
  const ref = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-visible');
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            el.classList.add('is-visible');
            observer.disconnect();
          }
        }
      },
      { threshold: 0.15, rootMargin: '0px 0px -40px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const Tag = as;
  return (
    <Tag
      ref={ref as never}
      className={`reveal${className ? ` ${className}` : ''}`}
      style={{ ...style, '--reveal-delay': `${delay}ms` } as CSSProperties}
    >
      {children}
    </Tag>
  );
}
