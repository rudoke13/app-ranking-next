import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { contrastRatio, themeBarColor } from "./theme-colors"

// Cores do bloco 5 (spec 2026-12-03-cores-design.md): claro com o azul
// #12799F; escuro cinza #222222 (pedido do usuário, no lugar do preto), com o
// azul só como destaque.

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

test("tema escuro: fundo #222222, cartões, bordas e azul de destaque", () => {
  assert.equal(dark("background"), "#222222")
  assert.equal(dark("card"), "#2a2a2a")
  assert.equal(dark("popover"), "#2a2a2a")
  assert.equal(dark("secondary"), "#2f2f2f")
  assert.equal(dark("muted"), "#2f2f2f")
  assert.equal(dark("accent"), "#333333")
  assert.equal(dark("border"), "#3a3a3a")
  assert.equal(dark("input"), "#3a3a3a")
  assert.equal(dark("primary"), "#4fb3d9")
  assert.equal(dark("muted-foreground"), "#b8b8b8")
  assert.equal(dark("sidebar"), "#1a1a1a")
})

test("contraste de texto de pelo menos 4,5:1 nos dois temas", () => {
  for (const theme of [light, dark]) {
    assert.ok(contrastRatio(theme("primary-foreground"), theme("primary")) >= 4.5)
    assert.ok(contrastRatio(theme("muted-foreground"), theme("card")) >= 4.5)
    assert.ok(contrastRatio(theme("foreground"), theme("background")) >= 4.5)
  }
  // selos vermelhos/amarelos e textos azuis em todas as superfícies do escuro
  for (const surface of ["background", "card", "muted", "accent", "sidebar"]) {
    for (const color of ["destructive", "warning", "primary", "muted-foreground"]) {
      assert.ok(
        contrastRatio(dark(color), dark(surface)) >= 4.5,
        `${color} sobre ${surface}: ${contrastRatio(dark(color), dark(surface)).toFixed(2)}`
      )
    }
  }
  // a fórmula: preto sobre branco é 21:1
  assert.equal(Math.round(contrastRatio("#000000", "#ffffff")), 21)
})

test("barra do navegador segue o tema do app, não o do celular", () => {
  // no escuro, a mesma cor do cabeçalho (--sidebar), sem emenda no topo
  assert.equal(themeBarColor("dark"), dark("sidebar"))
  assert.equal(themeBarColor("light"), "#12799f")
})

test("cabeçalho e barra de baixo usam a cor do tema no escuro, sem cor fixa", () => {
  for (const file of ["src/components/app/AppHeader.tsx", "src/components/app/BottomNav.tsx"]) {
    const source = readFileSync(join(process.cwd(), file), "utf8")
    assert.match(source, /dark:bg-sidebar/, file)
    assert.doesNotMatch(source, /dark:bg-\[#/, file)
  }
})

// Revisão final das cores.
const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8")

// Mistura a cor `top` com opacidade `alpha` sobre `base` (#rrggbb).
const blend = (top: string, alpha: number, base: string) =>
  "#" +
  [1, 3, 5]
    .map((index) => {
      const value =
        alpha * parseInt(top.slice(index, index + 2), 16) +
        (1 - alpha) * parseInt(base.slice(index, index + 2), 16)
      return Math.round(value).toString(16).padStart(2, "0")
    })
    .join("")

test("barra do navegador: tag do próprio app, que o Next não recria ao trocar de tela", () => {
  // A tag que vem do `viewport` do Next volta para a cor fixa a cada troca
  // de tela; o app cria e atualiza a sua, pelo id.
  const layout = source("src/app/layout.tsx")
  assert.doesNotMatch(layout, /themeColor\s*:/)
  assert.match(layout, /THEME_BAR_META_ID/)
  assert.match(layout, /createElement\("meta"\)/)
  const toggle = source("src/components/app/ThemeToggle.tsx")
  assert.match(toggle, /setThemeBarMeta\(/)
})

test("barra de baixo no claro: rótulos brancos inteiros e item ativo numa caixa mais escura", () => {
  const nav = source("src/components/app/BottomNav.tsx")
  // sem rótulo branco transparente sobre o azul (#12799f): 3,15:1
  assert.doesNotMatch(nav, /(^|[\s"])text-primary-foreground\/\d+/)
  assert.match(nav, /bg-black\/15 text-primary-foreground/)
  const white = light("primary-foreground")
  assert.ok(contrastRatio(white, light("primary")) >= 4.5)
  assert.ok(contrastRatio(white, blend("#000000", 0.15, light("primary"))) >= 4.5)
})

test("selo azul e iniciais do avatar no claro: azul escuro #0b5a78 sobre o fundo claro", () => {
  const pill = source("src/components/app/StatPill.tsx")
  assert.match(pill, /info: "[^"]*text-secondary-foreground dark:text-primary"/)
  const avatar = source("src/components/app/UserAvatar.tsx")
  assert.match(avatar, /text-secondary-foreground dark:text-primary/)
  // fundo do selo: azul a 10% sobre o cartão claro
  const pillBg = blend(light("primary"), 0.1, light("card"))
  assert.ok(contrastRatio(light("secondary-foreground"), pillBg) >= 4.5)
  assert.ok(contrastRatio(dark("primary"), blend(dark("primary"), 0.1, dark("card"))) >= 4.5)
})
