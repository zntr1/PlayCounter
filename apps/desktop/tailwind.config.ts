import type { Config } from "tailwindcss";

// Theme-aware color: reads an RGB triple from a CSS variable defined in
// styles.css so Tailwind opacity modifiers (bg-surface/50) keep working.
const rgb = (variable: string) => `rgb(var(${variable}) / <alpha-value>)`;

export default {
  content: [
    "./index.html",
    "./overlay.html",
    "./quick-note.html",
    "./src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: rgb("--color-bg"),
        surface: rgb("--color-surface"),
        "surface-hover": rgb("--color-surface-hover"),
        border: rgb("--color-border"),
        text: rgb("--color-text"),
        "text-muted": rgb("--color-text-muted"),
        "text-faint": rgb("--color-text-faint"),
        accent: {
          DEFAULT: rgb("--color-accent"),
          hover: rgb("--color-accent-hover"),
          tint: "var(--color-accent-tint)",
          fg: rgb("--color-accent-fg"),
          ink: rgb("--color-accent-ink"),
        },
        success: {
          DEFAULT: rgb("--color-success"),
          tint: rgb("--color-success-tint"),
          border: rgb("--color-success-border"),
        },
        warning: {
          DEFAULT: rgb("--color-warning"),
          tint: rgb("--color-warning-tint"),
          border: rgb("--color-warning-border"),
        },
        danger: {
          DEFAULT: rgb("--color-danger"),
          solid: rgb("--color-danger-solid"),
          "solid-hover": rgb("--color-danger-solid-hover"),
          tint: "var(--color-danger-tint)",
          border: "var(--color-danger-border)",
        },
        info: {
          DEFAULT: rgb("--color-info"),
          tint: "var(--color-info-tint)",
          border: "var(--color-info-border)",
        },
        community: {
          DEFAULT: rgb("--color-community"),
          tint: rgb("--color-community-tint"),
          border: rgb("--color-community-border"),
        },
        status: {
          playing: rgb("--color-status-playing"),
          endless: rgb("--color-status-endless"),
          "on-hold": rgb("--color-status-on-hold"),
          finished: rgb("--color-status-finished"),
          completed: rgb("--color-status-completed"),
          "more-content": rgb("--color-status-more-content"),
          "want-to-play": rgb("--color-status-want-to-play"),
          "want-to-replay": rgb("--color-status-want-to-replay"),
          dropped: rgb("--color-status-dropped"),
          "not-planned": rgb("--color-status-not-planned"),
        },
        tier: {
          s: rgb("--color-tier-s"),
          a: rgb("--color-tier-a"),
          b: rgb("--color-tier-b"),
          c: rgb("--color-tier-c"),
          d: rgb("--color-tier-d"),
          f: rgb("--color-tier-f"),
        },
        favorite: rgb("--color-favorite"),
      },
      fontFamily: {
        sans: ["Inter", "Segoe UI", "system-ui", "sans-serif"],
      },
      boxShadow: {
        raised: "var(--shadow-raised)",
        sidebar: "var(--shadow-sidebar)",
        "card-hover": "var(--shadow-card-hover)",
        cover: "var(--shadow-cover)",
        "cover-lit": "var(--shadow-cover-lit)",
      },
      keyframes: {
        pop: {
          "0%": { transform: "scale(1)" },
          "40%": { transform: "scale(1.4)" },
          "100%": { transform: "scale(1)" },
        },
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        // Sidebar labels arriving when the rail expands. Opacity and
        // transform only, so the compositor carries it and the library next
        // to it is never relaid out.
        "label-in": {
          "0%": { opacity: "0", transform: "translateX(-6px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        // Rail tooltips are centred on the button with translateY(-50%), so
        // their entrance has to carry that offset through every frame or the
        // label drops half its height and snaps back at the end.
        "tooltip-in": {
          "0%": { opacity: "0", transform: "translate(-4px, -50%)" },
          "100%": { opacity: "1", transform: "translate(0, -50%)" },
        },
        "tip-in": {
          "0%": { opacity: "0", transform: "translateY(-2px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "toast-in": {
          "0%": { opacity: "0", transform: "translateX(16px) scale(0.98)" },
          "100%": { opacity: "1", transform: "translateX(0) scale(1)" },
        },
        "toast-out": {
          "0%": { opacity: "1", transform: "translateX(0) scale(1)" },
          "100%": { opacity: "0", transform: "translateX(16px) scale(0.98)" },
        },
        "modal-in": {
          "0%": {
            opacity: "0",
            transform: "translateY(8px) scale(0.98)",
          },
          "100%": {
            opacity: "1",
            transform: "translateY(0) scale(1)",
          },
        },
        // Single heart: pop in, float up slightly, fade away.
        "heart-float": {
          "0%": { opacity: "0", transform: "translate(-50%, -50%) scale(0.6)" },
          "15%": { opacity: "1", transform: "translate(-50%, -50%) scale(1)" },
          "100%": {
            opacity: "0",
            transform: "translate(-50%, calc(-50% - 120px)) scale(1)",
          },
        },
      },
      animation: {
        pop: "pop 320ms ease-out",
        "fade-in": "fade-in 200ms ease-out",
        "label-in": "label-in 180ms ease-out",
        "tooltip-in": "tooltip-in 140ms ease-out",
        "tip-in": "tip-in 120ms ease-out",
        "toast-in": "toast-in 220ms ease-out",
        "toast-out": "toast-out 260ms ease-in forwards",
        "modal-in": "modal-in 180ms cubic-bezier(0.16, 1, 0.3, 1)",
        "heart-float": "heart-float 1.4s ease-out forwards",
        // Tailwind's ping and pulse, but a few runs instead of endless ones:
        // an attention dot needn't keep the GPU busy for hours.
        "ping-few": "ping 1s cubic-bezier(0, 0, 0.2, 1) 3",
        "pulse-few": "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) 3",
      },
      gridTemplateColumns: {
        14: "repeat(14, minmax(0, 1fr))",
      },
    },
  },
  plugins: [],
} satisfies Config;
