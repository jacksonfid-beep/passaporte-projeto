// middleware.js — protege o app com usuário e senha (HTTP Basic Auth).
// Variáveis de ambiente: APP_USER e APP_PASSWORD.
// O webhook do GitHub fica de fora (ele tem a própria assinatura).
import { NextResponse } from "next/server";

export const config = { matcher: ["/((?!api/webhook/github).*)"] };

export function middleware(req) {
  const user = process.env.APP_USER;
  const pass = process.env.APP_PASSWORD;
  if (!user || !pass) {
    return new NextResponse("Configure APP_USER e APP_PASSWORD.", { status: 503 });
  }
  const header = req.headers.get("authorization") || "";
  if (header.startsWith("Basic ")) {
    try {
      const [u, ...rest] = atob(header.slice(6)).split(":");
      if (u === user && rest.join(":") === pass) return NextResponse.next();
    } catch (e) {}
  }
  return new NextResponse("Acesso restrito", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Passaporte de Projeto"' },
  });
}
