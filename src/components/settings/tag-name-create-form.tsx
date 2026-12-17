import { type FormEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "@/design-system";

type TagNameCreateFormProps = {
  label: string;
  pending: boolean;
  disabled: boolean;
  validate: (name: string) => string | null;
  onCreate: (name: string) => Promise<unknown>;
  draft?: { name: string; setName: (name: string) => void };
};

export function TagNameCreateForm({ label, pending, disabled, validate, onCreate, draft }: TagNameCreateFormProps) {
  const { t: tc } = useTranslation("common");
  const { t } = useTranslation("settings");
  const inputId = useId();
  const errorId = useId();
  const [localName, setLocalName] = useState("");
  const name = draft?.name ?? localName;
  const setName = draft?.setName ?? setLocalName;
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (pending || disabled || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    const active = document.activeElement;
    if (active === document.body || formRef.current?.contains(active)) inputRef.current?.focus();
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pending) return;
    const next = name.trim();
    const validation = validate(next);
    setError(validation);
    if (validation) return;
    try {
      await onCreate(next);
      restoreFocusRef.current = true;
      setName("");
    } catch {
      setError(t("tag_manage.create_failed"));
    }
  }

  return (
    <form ref={formRef} className="space-y-1.5" onSubmit={(event) => void submit(event)}>
      <label htmlFor={inputId} className="block text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
          ref={inputRef}
          data-tag-create-input
          value={name}
          disabled={disabled || pending}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
        <Button type="submit" size="sm" disabled={disabled || pending}>
          {tc(pending ? "adding" : "add")}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
