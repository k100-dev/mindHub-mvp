import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DashboardShell } from "./dashboard-shell";
vi.mock("next/navigation", () => ({ usePathname: () => "/app/agenda" }));
vi.mock("./sign-out-button", () => ({ SignOutButton: () => <button>Sair</button> }));
afterEach(cleanup);
test("recorte mantém agenda e pacientes e reduz as opções secundárias", () => {
  render(<DashboardShell name="Profissional de teste" modoEssencial><p>Conteúdo protegido</p></DashboardShell>);
  expect(screen.getByRole("link", { name: "Agenda" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByRole("link", { name: "Pacientes" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Relatórios" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Configurações" })).not.toBeInTheDocument();
  expect(screen.getByText("Conteúdo protegido")).toBeInTheDocument();
});
test("navegação completa continua disponível fora do recorte", () => {
  render(<DashboardShell name="Profissional de teste"><p>Conteúdo</p></DashboardShell>);
  expect(screen.getByRole("link", { name: "Relatórios" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Configurações" })).toBeInTheDocument();
});
