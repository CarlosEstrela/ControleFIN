"use client";

import { InputHTMLAttributes, useEffect, useRef, useState } from "react";

const numberFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatCents(cents: number) {
  return numberFormatter.format(cents / 100);
}

function centsFromInput(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

export function parseBRLToCents(value: FormDataEntryValue | null) {
  const text = typeof value === "string" ? value.trim() : "";
  const negative = text.startsWith("-");
  const cents = centsFromInput(text);
  return negative ? -cents : cents;
}

type CurrencyInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "defaultValue" | "onChange"> & {
  defaultCents?: number;
  allowNegative?: boolean;
};

export function CurrencyInput({
  defaultCents,
  allowNegative = false,
  className = "",
  ...props
}: CurrencyInputProps) {
  const [value, setValue] = useState(() => defaultCents === undefined ? "" : formatCents(defaultCents));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) return;
    const reset = () => setValue(defaultCents === undefined ? "" : formatCents(defaultCents));
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [defaultCents]);

  return (
    <span className="flex min-w-0 items-center rounded-lg border border-white/10 bg-slate-900 focus-within:border-emerald-500">
      <span aria-hidden="true" className="pl-3 text-sm text-slate-400">R$</span>
      <input
        {...props}
        ref={inputRef}
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          const negative = allowNegative && raw.includes("-");
          const digits = raw.replace(/\D/g, "");
          setValue(digits ? `${negative ? "-" : ""}${formatCents(Number(digits))}` : negative ? "-" : "");
        }}
        className={`min-w-0 flex-1 bg-transparent px-2 py-2.5 text-sm text-white outline-none ${className}`}
      />
    </span>
  );
}
