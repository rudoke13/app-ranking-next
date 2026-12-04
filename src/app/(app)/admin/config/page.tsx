import { redirect } from "next/navigation"

// "Programar datas" virou Admin → Rodadas (spec 2026-12-04-rodadas-independentes):
// cada rodada tem as próprias datas e é editada lá.
export default function AdminConfigPage() {
  redirect("/admin/rodadas")
}
