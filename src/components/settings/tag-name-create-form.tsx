import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "@/design-system";

type TagNameCreateFormProps = {
  label: string;
  pending: boolean;
  disabled: boolean;
  validate: (name: string) => string | null;
  onCreate: (name: string) => Promise<unknown>;
};

export function TagNameCreateForm({ label, pending, disabled, validate, onCreate }: TagNameCreateFormProps) {
  const { t: tc } = useTranslation("common");
  const { t } = useTranslation("settings");
  const inputId = useId();
  const errorId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pending) return;
    const next = name.trim();
    const validation = validate(next);
    setError(validation);
    if (validation) return;
    try {
      await onCreate(next);
      setName("");
    } catch {
      setError(t("tag_manage.create_failed"));
    }
  }

  return (
    <form className="mb-3 space-y-1.5" onSubmit={(event) => void submit(event)}>
      <label htmlFor={inputId} className="block text-sm font-medium">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <Input
          id={inputId}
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
