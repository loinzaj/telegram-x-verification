import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#111111",
        paper: "#FFFFFF",
        accent: "#1689C9",
        night: "#0A0A0A",
        charcoal: "#171717",
        line: "#E5E5E5",
        "line-dark": "#333333",
      },
    },
  },
  plugins: [],
};

export default config;
