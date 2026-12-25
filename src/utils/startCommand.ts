/// <reference types="vite/client" />
/** The published app is built and served by `npm start`; from the source, Vite runs with `npm run dev`. */
export const START_COMMAND: string = import.meta.env.PROD ? 'npm start' : 'npm run dev';
