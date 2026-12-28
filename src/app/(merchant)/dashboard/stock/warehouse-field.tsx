"use client";

/** A warehouse a document can name (an active one of the store). */
export type WarehouseChoice = { id: string; name: string; is_default: boolean; sales: boolean };

/**
 * The warehouse of a receipt, issue, stock-take or transfer. Nothing is shown while the store has one
 * warehouse: the database then uses the default, as before warehouses existed. Controlled when `value`
 * is given (the issue and transfer forms show the stock of the chosen warehouse).
 */
export default function WarehouseField({ label, name = "warehouse_id", warehouses, defaultValue, value, onChange, hint, exclude }: {
  label: string; name?: string; warehouses: WarehouseChoice[]; defaultValue?: string; value?: string;
  onChange?: (id: string) => void; hint?: string; exclude?: string;
}) {
  if (warehouses.length < 2) return null;
  const first = warehouses.find((warehouse) => warehouse.is_default) ?? warehouses[0];
  return (
    <label className="ui-field"><span>{label}</span>
      <select className="ui-select" name={name} required {...(value !== undefined ? { value } : { defaultValue: defaultValue || first.id })}
        onChange={(event) => onChange?.(event.target.value)}>
        {warehouses.map((warehouse) => (
          <option key={warehouse.id} value={warehouse.id} disabled={warehouse.id === exclude}>
            {warehouse.name}{warehouse.sales ? " · trừ khi bán" : ""}
          </option>
        ))}
      </select>
      {hint && <small className="ui-hint">{hint}</small>}
    </label>
  );
}
