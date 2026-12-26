import clsx from "clsx";
import { cn } from "./cn";
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type RefObject,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Loader2, X, type LucideIcon } from "lucide-react";
import { hasOpenContextMenu } from "./ContextMenu";
import { ModalWindowDragRegion } from "./shell/ModalWindowDragRegion";
import { getT } from "../i18n";

const t = getT("common");

export {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSubmenu,
  ContextMenuHeading,
  ContextMenuSeparator,
  useContextMenu,
  useAnchoredMenu,
} from "./ContextMenu";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "active";

const buttonBase =
  "inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50";

const buttonVariants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-accent-fg hover:bg-accent-hover",
  secondary: "border border-border bg-surface text-text hover:bg-surface-hover",
  ghost: "text-text-muted hover:bg-surface-hover hover:text-text",
  // A toggle that is currently on, in the same language as a selected Pill.
  active:
    "border border-accent/70 bg-accent-tint text-accent-ink hover:border-accent",
  danger: "bg-danger-solid text-white hover:bg-danger-solid-hover",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  icon?: LucideIcon;
  loading?: boolean;
};

export function Button({
  variant = "secondary",
  icon: Icon,
  loading = false,
  className,
  children,
  type = "button",
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(buttonBase, buttonVariants[variant], className)}
      {...rest}
    >
      {loading ? (
        <Loader2 size={15} className="animate-spin" />
      ) : Icon ? (
        <Icon size={15} />
      ) : null}
      {children}
    </button>
  );
}

type IconButtonIntent = "default" | "danger";

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: LucideIcon;
  intent?: IconButtonIntent;
};

const iconButtonIntents: Record<IconButtonIntent, string> = {
  default:
    "border-border text-text-muted hover:bg-surface-hover hover:text-text",
  danger:
    "border-border text-text-muted hover:border-danger-border hover:bg-danger-tint hover:text-danger",
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      icon: Icon,
      intent = "default",
      className,
      children,
      type = "button",
      ...rest
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-grid h-8 w-8 shrink-0 place-items-center rounded-md border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
          iconButtonIntents[intent],
          className,
        )}
        {...rest}
      >
        {Icon ? <Icon size={15} /> : children}
      </button>
    );
  },
);

type InputProps = InputHTMLAttributes<HTMLInputElement>;

export function AnimatedCount({
  value,
  className,
}: {
  value: number;
  className?: string;
}) {
  const [animate, setAnimate] = useState(false);
  const previous = useRef(value);

  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    setAnimate(true);
    const timer = setTimeout(() => setAnimate(false), 320);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <span className={cn("inline-block", animate && "animate-pop", className)}>
      {value}
    </span>
  );
}

export function Input({ className, ...rest }: InputProps) {
  return (
    <input
      className={cn(
        "pc-input min-w-0 rounded-md border border-border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-faint outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/30",
        className,
      )}
      {...rest}
    />
  );
}

/** Native inputs retain their labels, keyboard behavior and change events. */
export const Switch = forwardRef<HTMLInputElement, Omit<InputProps, "type">>(
  function Switch({ className, ...rest }, ref) {
    return (
      <input
        {...rest}
        ref={ref}
        type="checkbox"
        className={cn("pc-switch", className)}
      />
    );
  },
);

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  containerClassName?: string;
};

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    { className, containerClassName, disabled, children, ...rest },
    ref,
  ) {
    return (
      <span className={cn("relative inline-flex min-w-0", containerClassName)}>
        <select
          {...rest}
          ref={ref}
          disabled={disabled}
          className={cn(
            "pc-select min-w-0 w-full appearance-none rounded-md border border-border bg-surface py-2 pl-3 pr-9 text-sm text-text outline-none transition hover:border-text-faint focus:border-accent focus:ring-2 focus:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          {children}
        </select>
        <ChevronDown
          size={14}
          aria-hidden="true"
          className={clsx(
            "pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-muted",
            disabled && "opacity-50",
          )}
        />
      </span>
    );
  },
);

type PillProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  selected?: boolean;
  icon?: LucideIcon;
  /** Rendered as a quiet trailing number, e.g. a shelf's game count. */
  count?: number;
};

/** A one-click choice: filter value, shelf, status. Loud enough to read as a
 *  control, quiet enough to put twenty of them in a row. */
export const Pill = forwardRef<HTMLButtonElement, PillProps>(function Pill(
  {
    selected = false,
    icon: Icon,
    count,
    className,
    children,
    "aria-pressed": ariaPressed,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      // A tab says it is open with aria-selected, a menu button opens a menu:
      // neither is a toggle.
      aria-pressed={
        rest.role === "tab" || rest["aria-haspopup"]
          ? undefined
          : (ariaPressed ?? selected)
      }
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
        selected
          ? "border-accent/70 bg-accent-tint text-accent-ink"
          : "border-border bg-surface text-text-muted hover:border-accent/40 hover:bg-surface-hover hover:text-text",
        className,
      )}
      {...rest}
    >
      {Icon ? <Icon size={14} /> : null}
      {children}
      {count !== undefined ? (
        <span
          className={clsx(
            "ml-0.5 font-mono text-[11px] tabular-nums",
            selected ? "text-accent-ink/80" : "text-text-faint",
          )}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
});

// Closes an open overlay (modal, menu) when the user presses Escape.
export function useEscapeKey(
  onClose: () => void,
  containerRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        hasOpenContextMenu()
      )
        return;
      if (containerRef) {
        const dialogs = [
          ...document.querySelectorAll<HTMLElement>(
            '[role="dialog"]:not([data-tour-card])',
          ),
        ].filter((dialog) => dialog.getClientRects().length > 0);
        if (dialogs.length && dialogs.at(-1) !== containerRef.current) return;
      }
      event.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, containerRef]);
}

export type ModalSize = "sm" | "md" | "lg" | "wide" | "xl" | "full";

const modalSizes: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  wide: "max-w-4xl",
  xl: "max-w-5xl",
  full: "h-[80vh] max-w-none",
};

// Focus goes back to what had it before the dialog showed. A layout effect,
// so that is still the card: a passive effect can run after the frame in
// which the controller already put its ring (and focus) on the dialog's
// first tab. The element is kept in a ref, and a run that finds focus inside
// the dialog leaves it alone: StrictMode runs this twice in development, the
// second time with focus on the dialog's first tab already.
export function useDialogFocus(containerRef: RefObject<HTMLElement | null>) {
  const returnTo = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const active = document.activeElement as HTMLElement | null;
    if (!container.contains(active)) returnTo.current = active;
    // iframe: a video player in a dialog is one stop of Tab too.
    const focusableSelector =
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),iframe,[tabindex]:not([tabindex="-1"])';
    const preferred = container.querySelector<HTMLElement>("[data-autofocus]");
    (preferred ?? container).focus();

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Tab") return;
      const focusable = [
        ...container!.querySelectorAll<HTMLElement>(focusableSelector),
      ].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        container!.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (document.activeElement === container) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    container.addEventListener("keydown", handleKeyDown);
    return () => {
      container.removeEventListener("keydown", handleKeyDown);
      requestAnimationFrame(() => {
        const previous = returnTo.current;
        if (document.activeElement === document.body)
          (previous?.isConnected
            ? previous
            : document.querySelector<HTMLElement>("[data-tour-card]")
          )?.focus();
      });
    };
  }, [containerRef]);
}

export function Modal({
  size = "md",
  labelId,
  eyebrow,
  title,
  subtitle,
  icon: Icon,
  iconSpin = false,
  media,
  header,
  onClose,
  footer,
  className,
  bodyClassName,
  dataTour,
  backdropDataTour,
  closeOnBackdrop = true,
  anchor = "center",
  children,
}: {
  size?: ModalSize;
  labelId: string;
  eyebrow?: string;
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  iconSpin?: boolean;
  /** Replaces the icon tile, e.g. with the game's cover art. */
  media?: ReactNode;
  /**
   * Replaces the whole standard header (eyebrow, title, subtitle, close
   * button). The caller then owns the close button and must render an
   * element with id `labelId` for the dialog's accessible name.
   */
  header?: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  className?: string;
  bodyClassName?: string;
  dataTour?: string;
  backdropDataTour?: string;
  /** false: a click next to the dialog does nothing, for one where a
   *  misclick would lose what the player did. Escape and X still close. */
  closeOnBackdrop?: boolean;
  /** "top": the dialog keeps its top edge where it is and grows or shrinks
   *  downward, so a tabbed dialog whose tabs differ in height (or load in
   *  steps) never moves its header. Centered by default. */
  anchor?: "center" | "top";
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEscapeKey(onClose, panelRef);
  useDialogFocus(panelRef);

  return createPortal(
    <div
      data-tour={backdropDataTour}
      data-modal-backdrop
      className={cn(
        "fixed inset-0 z-50 grid bg-black/65 p-4 backdrop-blur-sm sm:p-6",
        anchor === "top"
          ? "items-start justify-items-center pt-[5vh] sm:pt-[5vh]"
          : "place-items-center",
      )}
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
      // React portals bubble events through the React tree: keep right-clicks
      // inside a modal from opening an underlying card's context menu.
      onContextMenu={(event) => event.stopPropagation()}
    >
      <ModalWindowDragRegion />
      <div
        ref={panelRef}
        data-tour={dataTour}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        tabIndex={-1}
        className={cn(
          "relative flex max-h-[90vh] w-full animate-modal-in flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-raised outline-none motion-reduce:animate-none",
          modalSizes[size],
          className,
        )}
      >
        {header ?? (
          <div
            data-modal-header
            className="relative shrink-0 border-b border-border bg-gradient-to-br from-accent/10 via-surface to-surface px-5 py-5 before:absolute before:inset-x-5 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-accent/80 before:to-transparent sm:px-6 sm:before:inset-x-6"
          >
            <div className="flex items-start gap-3">
              {media ?? null}
              {!media && Icon ? (
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-accent/20 bg-accent-tint text-accent-ink shadow-sm">
                  <Icon
                    size={21}
                    className={
                      iconSpin
                        ? "animate-spin motion-reduce:animate-none"
                        : undefined
                    }
                  />
                </div>
              ) : null}
              <div className="min-w-0 flex-1">
                {eyebrow ? (
                  <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent-ink">
                    {eyebrow}
                  </div>
                ) : null}
                <h2 id={labelId} className="mt-0.5 text-xl font-bold text-text">
                  {title}
                </h2>
                {subtitle ? (
                  <p
                    className="mt-1 truncate text-sm text-text-muted"
                    title={subtitle}
                  >
                    {subtitle}
                  </p>
                ) : null}
              </div>
              <IconButton icon={X} aria-label={t("Close")} onClick={onClose} />
            </div>
          </div>
        )}
        <div
          data-controller-scroll
          className={cn(
            "min-h-0 flex-1 overflow-y-auto p-5 sm:p-6",
            bodyClassName,
          )}
        >
          {children}
        </div>
        {footer ? (
          <div
            data-modal-footer
            className="shrink-0 border-t border-border bg-surface px-5 py-4 sm:px-6"
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
