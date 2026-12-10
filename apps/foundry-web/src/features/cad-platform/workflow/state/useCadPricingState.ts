import { useRef, useState } from "react";
import { type PriceCalculationResult, type SessionPriceCache } from "../domain/types";

/** Owns pricing state; effectful workflow services consume its explicit fields. */
export function useCadPricingState() {
  const [priceRestoring,setPriceRestoring]=useState(false);
  const [priceRestoreFailed,setPriceRestoreFailed]=useState(false);
  const priceRestoreEpoch=useRef(0);
  const [unitPrice, setUnitPrice] = useState("");
  const [currency, setCurrency] = useState("HKD");
  const [priceMode, setPriceMode] = useState("provided");
  const [price, setPrice] = useState<{result: PriceCalculationResult; calculationId: string} | null>(null);
  const [sessionPrices, setSessionPrices] = useState<SessionPriceCache>({});
  const sessionPricesRef=useRef(sessionPrices);
  sessionPricesRef.current=sessionPrices;
  return { priceRestoring, setPriceRestoring, priceRestoreFailed, setPriceRestoreFailed, priceRestoreEpoch, unitPrice, setUnitPrice, currency, setCurrency, priceMode, setPriceMode, price, setPrice, sessionPrices, setSessionPrices, sessionPricesRef };
}
