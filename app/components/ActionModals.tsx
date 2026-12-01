"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export type ModalKind = "replay" | "watch";

interface ModalConfig {
  eyebrow: string;
  title: string;
  description: string;
  placeholder: string;
  submitLabel: string;
  routePrefix: string;
}

const MODAL_CONFIG: Record<ModalKind, ModalConfig> = {
  replay: {
    eyebrow: "Replay",
    title: "See exactly how it happened",
    description:
      "Paste a liquidated position or transaction. See price against your liquidation price, and a ledger of where every dollar of collateral went — price move versus fees.",
    placeholder: "Position key or transaction signature",
    submitLabel: "Replay",
    routePrefix: "/replay/",
  },
  watch: {
    eyebrow: "Watch",
    title: "See it coming",
    description:
      "Paste a wallet. See each open position's hours left at current borrow rates, with a range from recent history.",
    placeholder: "Wallet address",
    submitLabel: "Watch",
    routePrefix: "/watch/",
  },
};

interface ActionModalContextValue {
  openModal: (kind: ModalKind) => void;
  closeModal: () => void;
}

const ActionModalContext = createContext<ActionModalContextValue | null>(null);

export function useActionModal(): ActionModalContextValue {
  const ctx = useContext(ActionModalContext);
  if (!ctx) {
    throw new Error("useActionModal must be used within ActionModalProvider");
  }
  return ctx;
}

export function ActionModalProvider({ children }: { children: React.ReactNode }) {
  const [active, setActive] = useState<ModalKind | null>(null);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const openModal = useCallback((kind: ModalKind) => {
    setValue("");
    setActive(kind);
  }, []);

  const closeModal = useCallback(() => {
    setActive(null);
  }, []);

  useEffect(() => {
    if (!active) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setActive(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [active]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!active) return;
    const trimmed = value.trim();
    if (!trimmed) return;
    const target = `${MODAL_CONFIG[active].routePrefix}${trimmed}`;
    setActive(null);
    router.push(target);
  }

  const config = active ? MODAL_CONFIG[active] : null;

  return (
    <ActionModalContext.Provider value={{ openModal, closeModal }}>
      {children}
      {config && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="action-modal-title">
            <div className="modal-head">
              <div className="eyebrow">{config.eyebrow}</div>
              <button
                type="button"
                className="modal-close"
                onClick={closeModal}
                aria-label="Close modal"
              >
                ×
              </button>
            </div>
            <h2 id="action-modal-title" className="serif modal-title">
              {config.title}
            </h2>
            <p className="modal-desc">{config.description}</p>
            <form onSubmit={onSubmit} className="modal-form">
              <input
                ref={inputRef}
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={config.placeholder}
                aria-label={config.placeholder}
              />
              <button type="submit" disabled={!value.trim()}>
                {config.submitLabel}
              </button>
            </form>
          </div>
        </div>
      )}
    </ActionModalContext.Provider>
  );
}

export function HeroActions() {
  const { openModal } = useActionModal();

  return (
    <div className="cta-row">
      <button type="button" className="btn btn-lg" onClick={() => openModal("replay")}>
        Replay a liquidation
      </button>
      <button type="button" className="btn btn-secondary btn-lg" onClick={() => openModal("watch")}>
        Watch a position
      </button>
    </div>
  );
}
