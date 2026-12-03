import assert from "node:assert/strict"
import { test } from "node:test"

import { config } from "../proxy"
import { getNavItems } from "./nav"

test("menu tem Regras entre Desafios e Perfil, para jogador e admin", () => {
  assert.deepEqual(
    getNavItems("player").map((item) => item.label),
    ["Geral", "Ranking", "Desafios", "Regras", "Perfil"]
  )
  assert.equal(getNavItems("admin").at(-1)?.label, "Admin")
  assert.equal(getNavItems("player").find((item) => item.label === "Regras")?.href, "/regulamento")
})

test("a página do regulamento exige login", () => {
  assert.ok(config.matcher.includes("/regulamento/:path*"))
})
