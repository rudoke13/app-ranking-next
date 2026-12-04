import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { contrastRatio, themeBarColor } from "./theme-colors"

// Cores do bloco 5 (spec 2026-12-03-cores-design.md): claro com o azul
// #12799F; escuro preto, com o azul só como destaque.

const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8")

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`)
  assert.ok(start >= 0, `bloco ${selector} não encontrado`)
  const body = css.slice(start, css.indexOf("}", start))
  return (name: string) => {
    const match = body.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))
    assert.ok(match, `--${name} não encontrado em ${selector}`)
    return match[1].toLowerCase()
  }
}

const light = block(":root")
const dark = block(".dark")

test("tema claro: azul principal #12799f e texto azul escuro", () => {
  assert.equal(light("primary"), "#12799f")
  assert.equal(light("accent-foreground"), "#0b5a78")
  assert.equal(light("secondary-foreground"), "#0b5a78")
})

test("tema escuro: preto, cartões, bordas e azul de destaque", () => {
  assert.equal(dark("background"), "#000000")
  assert.equal(dark("card"), "#111111")
  assert.equal(dark("secondary"), "#161616")
  assert.equal(dark("muted"), "#161616")
  assert.equal(dark("border"), "#262626")
  assert.equal(dark("primary"), "#4fb3d9")
  assert.equal(dark("muted-foreground"), "#b8b8b8")
  assert.equal(dark("sidebar"), "#0a0a0a")
})

test("contraste de texto de pelo menos 4,5:1 nos dois temas", () => {
  for (const theme of [light, dark]) {
    assert.ok(contrastRatio(theme("primary-foreground"), theme("primary")) >= 4.5)
    assert.ok(contrastRatio(theme("muted-foreground"), theme("card")) >= 4.5)
    assert.ok(contrastRatio(theme("foreground"), theme("background")) >= 4.5)
  }
  assert.ok(contrastRatio(dark("destructive"), dark("card")) >= 4.5)
  assert.ok(contrastRatio(dark("warning"), dark("card")) >= 4.5)
  // a fórmula: preto sobre branco é 21:1
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff")), 21)
})

test("barra do navegador segue o tema do app, não o do celular", () => {
  assert.equal(themeBarColor("dark"), "#000000")
  assert.equal(themeBarColor("light"), "#12799f")
})
