import { z } from "zod";

export function displayReturnDay(day: string) {
  return day.split("-").reverse().join("/");
}

export function parseReturnDay(value: string) {
  const parts = /^(\d{2})(\/?)(\d{2})\2(\d{4})$/.exec(value);
  if (!parts) return "";
  const day = parts[4] + "-" + parts[3] + "-" + parts[1];
  return z.iso.date().safeParse(day).success ? day : "";
}

export const time24Pattern = "(?:[01][0-9]|2[0-3]):[0-5][0-9]";

export function isTime24(value: string) {
  return new RegExp(`^${time24Pattern}$`).test(value);
}

export function dateEntry(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/");
}

export function timeEntry(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? digits.slice(0, 2) + ":" + digits.slice(2) : digits;
}
