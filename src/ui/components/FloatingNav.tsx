import { useEffect, useLayoutEffect, useRef } from 'react';
import type { PageId } from '../../data/types';
import { NAV_ITEMS } from '../../logic/navigation';
import { NavIcon } from '../icons/Icons';

export interface FloatingNavProps {
  activePage: PageId;
  onSelectPage: (pageId: PageId) => void;
}

const MOBILE_MEDIA = '(max-width: 640px)';
const REDUCED_MOTION_MEDIA = '(prefers-reduced-motion: reduce)';

interface Point {
  x: number;
  y: number;
}

function getButtonOffset(buttonEl: HTMLButtonElement | undefined): Point | null {
  if (!buttonEl) {
    return null;
  }
  // Use layout offsets instead of getBoundingClientRect so :active press scaling never skews position.
  return {
    x: buttonEl.offsetLeft,
    y: buttonEl.offsetTop,
  };
}

// Builds keyframes along a soft curved arc so the circular highlight sweeps smoothly inside the capsule.
function buildCircularArcKeyframes(from: Point, to: Point, isHorizontal: boolean): Keyframe[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = 12;
  // Keep the arc compact so the circle stays comfortably inside the rounded capsule.
  const arcAmplitude = Math.min(4.2, Math.max(2, distance * 0.03));
  const keyframes: Keyframe[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    // Soft ease-in-out cubic curve with linear animation timing prevents double-easing.
    const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const arc = Math.sin(Math.PI * t) * arcAmplitude;
    const x = from.x + dx * eased + (isHorizontal ? 0 : arc);
    const y = from.y + dy * eased + (isHorizontal ? -arc : 0);
    const scale = 1 - Math.sin(Math.PI * t) * 0.07;

    keyframes.push({
      offset: t,
      transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(3)})`,
    });
  }

  return keyframes;
}

export function FloatingNav({ activePage, onSelectPage }: FloatingNavProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLSpanElement>(null);
  const buttonRefs = useRef<Partial<Record<PageId, HTMLButtonElement | null>>>({});
  const previousOffsetRef = useRef<Point | null>(null);
  const activeAnimationRef = useRef<Animation | null>(null);
  const activePageRef = useRef<PageId>(activePage);

  activePageRef.current = activePage;

  useLayoutEffect(() => {
    const listEl = listRef.current;
    const highlightEl = highlightRef.current;
    if (!listEl || !highlightEl) {
      return;
    }

    const next = getButtonOffset(buttonRefs.current[activePage] ?? undefined);
    if (!next) {
      return;
    }

    const prev = previousOffsetRef.current;
    previousOffsetRef.current = next;

    const restTransform = `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(1)`;
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia(REDUCED_MOTION_MEDIA).matches;

    if (activeAnimationRef.current) {
      activeAnimationRef.current.cancel();
      activeAnimationRef.current = null;
    }

    if (!prev || prefersReducedMotion || (Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.y - next.y) < 0.5)) {
      highlightEl.style.transform = restTransform;
      return;
    }

    const isHorizontal =
      typeof window.matchMedia === 'function' &&
      window.matchMedia(MOBILE_MEDIA).matches;

    highlightEl.style.transform = restTransform;

    if (typeof highlightEl.animate === 'function') {
      const animation = highlightEl.animate(
        buildCircularArcKeyframes(prev, next, isHorizontal),
        {
          duration: 260,
          easing: 'linear',
          fill: 'none',
        },
      );
      activeAnimationRef.current = animation;
      animation.onfinish = () => {
        if (activeAnimationRef.current === animation) {
          activeAnimationRef.current = null;
        }
      };
    }
  }, [activePage]);

  useEffect(() => {
    const syncPosition = () => {
      const listEl = listRef.current;
      const highlightEl = highlightRef.current;
      if (!listEl || !highlightEl) {
        return;
      }
      const next = getButtonOffset(buttonRefs.current[activePageRef.current] ?? undefined);
      if (!next) {
        return;
      }
      if (activeAnimationRef.current) {
        activeAnimationRef.current.cancel();
        activeAnimationRef.current = null;
      }
      previousOffsetRef.current = next;
      highlightEl.style.transform = `translate3d(${next.x.toFixed(2)}px, ${next.y.toFixed(2)}px, 0) scale(1)`;
    };

    window.addEventListener('resize', syncPosition);
    const mq =
      typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_MEDIA) : null;
    mq?.addEventListener('change', syncPosition);

    return () => {
      window.removeEventListener('resize', syncPosition);
      mq?.removeEventListener('change', syncPosition);
      if (activeAnimationRef.current) {
        activeAnimationRef.current.cancel();
        activeAnimationRef.current = null;
      }
    };
  }, []);

  return (
    <nav className="floating-nav" aria-label="Primary navigation">
      <div className="floating-nav-list" ref={listRef}>
        <span className="floating-nav-highlight" ref={highlightRef} aria-hidden="true" />
        {NAV_ITEMS.map((item) => {
          const isActive = item.id === activePage;
          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[item.id] = el;
              }}
              type="button"
              className="floating-nav-item tactile-press"
              aria-current={isActive ? 'page' : undefined}
              aria-label={item.label}
              onClick={() => onSelectPage(item.id)}
            >
              <span className="floating-nav-icon">
                <NavIcon pageId={item.id} size={19} />
              </span>
              <span className="floating-nav-tooltip" aria-hidden="true">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
