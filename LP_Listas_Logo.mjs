import { existsSync, mkdirSync, writeFileSync } from "node:fs";

if (!existsSync("package.json")) {
  throw new Error("Ejecutá el archivo desde la carpeta de LP Listas.");
}

const logo = `
  <g class="monogram" fill="#F2F5FF">
    <path d="M55 8h38c4 0 5 3 4 6L62 115c-2 6 0 8 6 8h19c3 0 4 2 3 5l-13 39c-1 3-3 4-6 4H35c-22 0-32-14-26-34L49 14c1-4 3-6 6-6Z"/>
    <path d="M72 218l35-112c9-31 37-51 66-51 29 0 49 21 49 47 0 39-34 70-72 70h-12c-3 0-4-2-3-5l12-38c5 3 11 3 16 1 10-4 17-14 16-22-1-7-6-11-13-11-10 0-18 7-22 18l-32 103c-1 4-3 5-7 5H76c-4 0-5-2-4-5Z"/>
  </g>
  <g class="lines" fill="#8F9DFF">
    <rect x="224" y="128" width="78" height="19" rx="9.5"/>
    <rect x="206" y="159" width="76" height="19" rx="9.5"/>
    <rect x="180" y="190" width="80" height="19" rx="9.5"/>
  </g>`;

const menu = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 310 230">
  <title>LP Listas</title>
  <style>
    @media (prefers-color-scheme: light) {
      .monogram { fill: #242E65; }
      .lines { fill: #5765CB; }
    }
  </style>${logo}
</svg>
`;

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <title>LP Listas</title>
  <rect x="1" y="1" width="62" height="62" rx="14" fill="#151B29"/>
  <g transform="translate(4 11) scale(.18)">${logo}
  </g>
</svg>
`;

mkdirSync("src/assets", { recursive: true });
mkdirSync("public", { recursive: true });
writeFileSync("src/assets/lp-listas.svg", menu);
writeFileSync("public/lp-listas-favicon.svg", favicon);
console.log("SVG de la opción 1 instalados en LP Listas.");