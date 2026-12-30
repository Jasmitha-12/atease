import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-plus-jakarta)", "Plus Jakarta Sans", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        canvas: "#F7F8FA",
        surface: "#FFFFFF",
        elevated: "#F2F4F7",
        brand: {
          DEFAULT: "#3B82F6",
          hover: "#2563EB",
          soft: "#EFF6FF",
          sky: "#60A5FA",
        },
        ink: {
          DEFAULT: "#0F172A",
          muted: "#64748B",
          subtle: "#94A3B8",
        },
      },
      boxShadow: {
        soft: "0 2px 10px rgba(15, 23, 42, 0.04), 0 1px 2px rgba(15, 23, 42, 0.03)",
        float: "0 18px 45px rgba(15, 23, 42, 0.09), 0 4px 12px rgba(15, 23, 42, 0.05)",
        tile: "0 10px 24px rgba(15, 23, 42, 0.08), 0 2px 6px rgba(15, 23, 42, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
