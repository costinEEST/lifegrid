export const cityTimeZones = [
  ["Bucharest, Romania", "Europe/Bucharest"],
  ["London, United Kingdom", "Europe/London"],
  ["Paris, France", "Europe/Paris"],
  ["Berlin, Germany", "Europe/Berlin"],
  ["Madrid, Spain", "Europe/Madrid"],
  ["Rome, Italy", "Europe/Rome"],
  ["Athens, Greece", "Europe/Athens"],
  ["Istanbul, Türkiye", "Europe/Istanbul"],
  ["New York, United States", "America/New_York"],
  ["Los Angeles, United States", "America/Los_Angeles"],
  ["Toronto, Canada", "America/Toronto"],
  ["São Paulo, Brazil", "America/Sao_Paulo"],
  ["Tokyo, Japan", "Asia/Tokyo"],
  ["Singapore", "Asia/Singapore"],
  ["New Delhi, India", "Asia/Kolkata"],
  ["Dubai, UAE", "Asia/Dubai"],
  ["Sydney, Australia", "Australia/Sydney"],
  ["Auckland, New Zealand", "Pacific/Auckland"]
];

export function deviceTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Bucharest";
}
