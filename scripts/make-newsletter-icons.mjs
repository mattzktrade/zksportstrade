import sharp from "sharp"
import fs from "fs"
import path from "path"

const dir = "public/images/newsletter"
fs.mkdirSync(dir, { recursive: true })
const red = "#F90202"

const icons = {
  "icon-feedback.png": `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none"><path d="M12 14h40a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H30l-10 10v-10H12a4 4 0 0 1-4-4V18a4 4 0 0 1 4-4z" stroke="${red}" stroke-width="3.5" stroke-linejoin="round"/><path d="M22 28h20M22 36h12" stroke="${red}" stroke-width="3.5" stroke-linecap="round"/></svg>`,
  "icon-calendar.png": `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none"><rect x="10" y="16" width="44" height="40" rx="4" stroke="${red}" stroke-width="3.5"/><path d="M10 28h44M22 10v12M42 10v12" stroke="${red}" stroke-width="3.5" stroke-linecap="round"/><path d="M22 38h8M34 38h8M22 46h8" stroke="${red}" stroke-width="3.5" stroke-linecap="round"/></svg>`,
  "icon-flag.png": `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" fill="none"><path d="M14 8v48" stroke="${red}" stroke-width="3.5" stroke-linecap="round"/><rect x="18" y="12" width="28" height="20" stroke="${red}" stroke-width="3.5"/><path d="M22 16h4v4h-4zM30 16h4v4h-4zM26 20h4v4h-4zM34 20h4v4h-4zM22 24h4v4h-4zM30 24h4v4h-4z" fill="${red}"/></svg>`,
  "icon-mail.png": `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none"><rect x="4" y="8" width="24" height="16" rx="2" stroke="${red}" stroke-width="2"/><path d="M6 10l10 8 10-8" stroke="${red}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  "icon-web.png": `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none"><circle cx="16" cy="16" r="11" stroke="${red}" stroke-width="2"/><path d="M5 16h22M16 5c3 3.5 4.5 7.5 4.5 11S19 24.5 16 27c-3-2.5-4.5-6.5-4.5-11S13 8.5 16 5z" stroke="${red}" stroke-width="2"/></svg>`,
  "icon-phone.png": `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" fill="none"><path d="M11 5h4l2 6-3 2a14 14 0 0 0 6 6l2-3 6 2v4c0 1-1 2-2 2C15 24 8 17 8 7c0-1 1-2 3-2z" stroke="${red}" stroke-width="2" stroke-linejoin="round"/></svg>`,
}

for (const [name, svg] of Object.entries(icons)) {
  const size = name.includes("mail") || name.includes("web") || name.includes("phone") ? 32 : 64
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(path.join(dir, name))
  console.log("wrote", name)
}
