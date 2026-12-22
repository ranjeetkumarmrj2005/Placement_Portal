import * as TabsPrimitive from '@radix-ui/react-tabs';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ElementRef,
} from 'react';
import { cn } from '../../lib/utils.js';

export const Tabs = TabsPrimitive.Root;

/**
 * Single-row horizontally scrollable tab list with subtle overflow fades and
 * directional chevron buttons so hidden tabs remain clearly discoverable on
 * tablet and mobile viewports (Task 5.1 Review Correction E).
 */
export const TabsList = forwardRef<
  ElementRef<typeof TabsPrimitive.List>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, forwardedRef) => {
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef],
  );

  const updateScroll = useCallback(() => {
    const el = innerRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScroll();
    const el = innerRef.current;
    if (!el) return;
    el.addEventListener('scroll', updateScroll, { passive: true });
    window.addEventListener('resize', updateScroll);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateScroll);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', updateScroll);
      window.removeEventListener('resize', updateScroll);
      ro?.disconnect();
    };
  }, [updateScroll]);

  function scrollByDir(dir: -1 | 1) {
    innerRef.current?.scrollBy({ left: dir * 220, behavior: 'smooth' });
  }

  return (
    <div className="relative flex w-full items-center">
      {canLeft ? (
        <button
          type="button"
          aria-label="Scroll tabs left"
          onClick={() => scrollByDir(-1)}
          className="absolute left-0 z-10 flex h-9 w-7 items-center justify-center border-r border-civic-border-soft bg-gradient-to-r from-civic-canvas via-civic-canvas to-civic-canvas/80 text-civic-ink hover:text-civic-sapphire-dark"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
      <TabsPrimitive.List
        ref={setRef}
        className={cn(
          'flex w-full flex-nowrap items-center gap-1 overflow-x-auto overflow-y-hidden border-b border-civic-border-soft [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          canLeft ? 'pl-7' : '',
          canRight ? 'pr-7' : '',
          className,
        )}
        {...props}
      />
      {canRight ? (
        <button
          type="button"
          aria-label="Scroll tabs right"
          onClick={() => scrollByDir(1)}
          className="absolute right-0 z-10 flex h-9 w-7 items-center justify-center border-l border-civic-border-soft bg-gradient-to-l from-civic-canvas via-civic-canvas to-civic-canvas/80 text-civic-ink hover:text-civic-sapphire-dark"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

export const TabsTrigger = forwardRef<
  ElementRef<typeof TabsPrimitive.Trigger>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'relative inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3.5 py-2 text-sm font-semibold text-civic-muted transition-colors hover:text-civic-ink focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-civic-sapphire data-[state=active]:border-civic-sapphire data-[state=active]:text-civic-sapphire-dark whitespace-nowrap',
      className,
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

export const TabsContent = forwardRef<
  ElementRef<typeof TabsPrimitive.Content>,
  ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn('mt-4 focus-visible:outline-none', className)}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;
