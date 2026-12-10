"use client";

import { useId } from "react";
import { DateField, type DateFieldProps } from "./DateField";
import { TimeField } from "./TimeField";

export function AppointmentField({ id, label, value, onChange, ref, required, ...props }: DateFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const [day = "", time = ""] = value.split("T");

  function change(nextDay: string, nextTime: string) {
    onChange(nextDay || nextTime ? nextDay + "T" + nextTime : "");
  }

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 grow">
          <DateField {...props} ref={ref} id={inputId} label="Data" value={day} required={required || !!time}
            onChange={nextDay => change(nextDay, time)} />
        </div>
        <div className="w-28">
          <TimeField id={inputId + "-time"} label="Horário" value={time} required={required || !!day}
            disabled={props.disabled} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]}
            onChange={nextTime => change(day, nextTime)} />
        </div>
      </div>
    </fieldset>
  );
}
