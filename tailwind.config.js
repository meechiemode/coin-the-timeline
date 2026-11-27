/** @type {import('tailwindcss').Config} */
export default {
  content: ["src/popup/**/*.{html,ts}", "src/options/**/*.{html,ts}", "src/ui/**/*.ts"],
  theme: {
    extend: {
      colors: {
        ink: "#101418",
        panel: "#171c21",
        panel2: "#1e252c",
        line: "#313a43",
        lime: "#d6f56a",
        mist: "#e7eeea",
        mute: "#a7b2ac",
        up: "#3ddc97",
        down: "#ff7a72",
      },
      fontFamily: {
        sans: ['"Avenir Next"', "Segoe UI", "Helvetica Neue", "sans-serif"],
      },
      boxShadow: {
        card: "0 16px 40px rgba(0,0,0,0.35)",
      },
    },
  },
  plugins: [],
};
