import { CalendarDays, Clock3, UsersRound } from "lucide-react";
import { Brand } from "@/components/brand";

export function AuthShell({ title, subtitle, children, footer, professional = false }: {
  title: string; subtitle: string; children: React.ReactNode; footer?: React.ReactNode; professional?: boolean;
}) {
  return <main className="access-page">
    <section className="access-story">
      <Brand inverse />
      <div className="access-story-content">
        <p className="access-kicker">CUIDADO COMEÇA COM ORGANIZAÇÃO</p>
        <h2>Mais presença.<br /><em>Uma rotina mais leve.</em></h2>
        <p>Seus pacientes, seus horários e cada próximo encontro, organizados no mesmo lugar.</p>
        <div className="access-features">
          <span><UsersRound size={18} /> Pacientes</span>
          <span><CalendarDays size={18} /> Agenda</span>
          <span><Clock3 size={18} /> Disponibilidade</span>
        </div>
      </div>
      <p className="access-signature">Um espaço para organizar. Mais tempo para cuidar.</p>
    </section>
    <section className="access-form-area">
      <div className="access-mobile-brand"><Brand /></div>
      <div className="access-form-card">
        <p className="eyebrow">{professional ? "Acesso profissional" : "Seu acesso"}</p>
        <h1>{title}</h1>
        <p className="access-subtitle">{subtitle}</p>
        {children}
        {footer && <div className="access-footer">{footer}</div>}
      </div>
      <p className="access-privacy">Acesso restrito a usuários autorizados.</p>
    </section>
  </main>;
}
