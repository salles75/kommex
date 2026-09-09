import { describe, expect, it } from "vitest";

import { formatCurrency, formatDateTime } from "./format";

describe("formatters pt-BR", () => {
  it("formata moeda brasileira", () => {
    expect(formatCurrency(1234.5)).toContain("1.234,50");
    expect(formatCurrency(1234.5)).toContain("R$");
  });

  it("não tenta formatar uma data inválida", () => {
    expect(formatDateTime("invalida")).toBe("Data indisponível");
  });
});
