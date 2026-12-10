import { Button, Dialog, DialogBody, DialogFooter, HTMLSelect, InputGroup, Switch } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import { PRICE_CALCULATION_LIMITS, type PriceCalculationCurrency, type PriceCalculationInput, type PriceCalculationLineInput, type PriceCalculationPriceMode, type PriceCalculationResult } from "#shared/price-calculation";
import { useI18n } from "../../../i18n/context";
import type { PriceCalculatorResponse } from "../services/agentPriceCalculator";
import "./PriceCalculatorDialog.css";

export type PriceCalculatorDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  calculate: (input: PriceCalculationInput) => Promise<PriceCalculatorResponse>;
  initialLines?: PriceCalculationLineInput[];
  sourceNotesReadOnly?: boolean;
};

const MAX_LINES = PRICE_CALCULATION_LIMITS.maximumLines;
const editableFields = ["name", "specification", "quantity", "unit", "unitPrice", "pricingUnit", "sourceNote"] as const;
type EditableField = typeof editableFields[number];
const emptyLine = (): PriceCalculationLineInput => ({ id: crypto.randomUUID(), name: "", specification: "", quantity: "", unit: "", unitPrice: "", pricingUnit: "", sourceNote: "" });

export function PriceCalculatorDialog({ isOpen, onClose, calculate, initialLines, sourceNotesReadOnly = false }: PriceCalculatorDialogProps) {
  const i18n = useI18n();
  const [lines, setLines] = useState<PriceCalculationLineInput[]>(() => initialLines?.map(line => ({ ...line })) ?? [emptyLine()]);
  const [currency, setCurrency] = useState<PriceCalculationCurrency>("CNY");
  const [priceMode, setPriceMode] = useState<PriceCalculationPriceMode>("provided");
  const [result, setResult] = useState<PriceCalculationResult | null>(null);
  const [calculationId, setCalculationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const requestVersion = useRef(0);
  useEffect(() => () => { requestVersion.current += 1; }, []);
  useEffect(() => {
    if (!isOpen) {
      requestVersion.current += 1;
      setBusy(false);
      setResult(null);
      setCalculationId(null);
      setError(null);
    }
  }, [isOpen]);

  function invalidate() {
    requestVersion.current += 1;
    setResult(null);
    setCalculationId(null);
    setError(null);
    setBusy(false);
    setSubmitted(false);
  }

  function editLine(id: string, field: EditableField, value: string) {
    invalidate();
    setLines(current => current.map(line => line.id === id ? { ...line, [field]: value } : line));
  }

  async function submit() {
    setSubmitted(true);
    setError(null);
    if (!lines.length) { setError(i18n.t("agentStudio.priceCalculator.empty")); return; }
    if (lines.length > MAX_LINES) { setError(i18n.t("agentStudio.priceCalculator.rowLimit")); return; }
    if (lines.some(line => !line.name.trim() || !line.quantity.trim() || !line.unit.trim() || !line.unitPrice.trim() || !line.pricingUnit.trim())) {
      setError(i18n.t("agentStudio.priceCalculator.missingFields"));
      return;
    }
    const version = ++requestVersion.current;
    setBusy(true);
    setResult(null);
    setCalculationId(null);
    try {
      const response = await calculate({ currency, priceMode, lines: lines.map(line => ({ ...line })) });
      if (version !== requestVersion.current) return;
      if (response.ok) { setResult(response.result); setCalculationId(response.calculationId ?? null); }
      else setError(response.errors.map(issue => `${issue.path}: ${issue.message}`).join("\n"));
    } catch (cause) {
      if (version === requestVersion.current) setError(`${i18n.t("agentStudio.priceCalculator.calculationFailed")} ${cause instanceof Error ? cause.message : ""}`.trim());
    } finally { if (version === requestVersion.current) setBusy(false); }
  }

  const amounts = new Map(result?.lines.map(line => [line.id, line.amount]));
  return (
    <Dialog className="agent-price-calculator" portalClassName="agent-price-calculator-portal" isOpen={isOpen} onClose={onClose} title={i18n.t("agentStudio.priceCalculator.title")} icon="calculator">
      <DialogBody>
        <p className="agent-price-calculator__description">{i18n.t("agentStudio.priceCalculator.description")}</p>
        <div className="agent-price-calculator__settings">
          <label>
            <span>{i18n.t("agentStudio.priceCalculator.currency")}</span>
            <HTMLSelect aria-label={i18n.t("agentStudio.priceCalculator.currency")} value={currency} options={["CNY", "HKD", "USD", "EUR"]}
              onChange={event => { invalidate(); setCurrency(event.currentTarget.value as PriceCalculationCurrency); }} />
          </label>
          <Switch checked={priceMode === "fictional_demo"} label={i18n.t("agentStudio.priceCalculator.fictionalPrices")}
            onChange={event => { invalidate(); setPriceMode(event.currentTarget.checked ? "fictional_demo" : "provided"); }} />
          <span>{i18n.t(priceMode === "fictional_demo" ? "agentStudio.priceCalculator.fictionalHelp" : "agentStudio.priceCalculator.providedHelp")}</span>
        </div>
        <div className="agent-price-calculator__table-scroll">
          <table className="agent-price-calculator__table">
            <thead><tr>
              {editableFields.slice(0, 6).map(field => <th key={field}>{i18n.t(`agentStudio.priceCalculator.${field}`)}</th>)}
              <th>{i18n.t("agentStudio.priceCalculator.amount")}</th>
              <th>{i18n.t("agentStudio.priceCalculator.sourceNote")}</th>
              <th><span className="agent-price-calculator__sr-only">{i18n.t("agentStudio.priceCalculator.actions")}</span></th>
            </tr></thead>
            <tbody>{lines.map((line, index) => (
              <tr key={line.id}>
                {editableFields.slice(0, 6).map(field => <td key={field}>
                  <InputGroup value={line[field] ?? ""} type="text" inputMode={field === "quantity" || field === "unitPrice" ? "decimal" : "text"}
                    aria-label={i18n.t("agentStudio.priceCalculator.rowField", { row: index + 1, field: i18n.t(`agentStudio.priceCalculator.${field}`) })}
                    aria-invalid={submitted && field !== "specification" && !(line[field] ?? "").trim()}
                    onChange={event => editLine(line.id, field, event.currentTarget.value)} />
                </td>)}
                <td className="agent-price-calculator__amount" data-testid={`price-amount-${index}`}>{amounts.get(line.id.trim()) ?? "—"}</td>
                <td><InputGroup value={line.sourceNote ?? ""} readOnly={sourceNotesReadOnly}
                  aria-label={i18n.t("agentStudio.priceCalculator.rowField", { row: index + 1, field: i18n.t("agentStudio.priceCalculator.sourceNote") })}
                  onChange={event => editLine(line.id, "sourceNote", event.currentTarget.value)} /></td>
                <td><Button minimal small icon="trash" aria-label={i18n.t("agentStudio.priceCalculator.removeRow", { row: index + 1 })}
                  onClick={() => { invalidate(); setLines(current => current.filter(item => item.id !== line.id)); }} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="agent-price-calculator__row-actions">
          <Button icon="add" small text={i18n.t("agentStudio.priceCalculator.addRow")} disabled={lines.length >= MAX_LINES}
            onClick={() => { invalidate(); setLines(current => [...current, emptyLine()]); }} />
          <span>{i18n.t("agentStudio.priceCalculator.rowCount", { count: lines.length })}</span>
        </div>
        {error ? <p className="agent-price-calculator__error" role="alert">{error}</p> : null}
        <div className="agent-price-calculator__summary" aria-live="polite">
          <span>{i18n.t("agentStudio.priceCalculator.total")}</span>
          <strong data-testid="price-total">{result ? `${result.currency} ${result.total}` : "—"}</strong>
          <small>{i18n.t(result ? "agentStudio.priceCalculator.rounding" : "agentStudio.priceCalculator.pending")}</small>
          {calculationId ? <small>{i18n.t("agentStudio.priceCalculator.receipt", { id: calculationId })}</small> : null}
        </div>
      </DialogBody>
      <DialogFooter actions={<>
        <Button text={i18n.t("agentStudio.priceCalculator.close")} onClick={onClose} />
        <Button intent="primary" icon="calculator" text={i18n.t("agentStudio.priceCalculator.calculate")} loading={busy} disabled={busy} onClick={() => void submit()} />
      </>} />
    </Dialog>
  );
}
