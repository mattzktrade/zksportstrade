-- Saturday-only Skybridge Terrace and Marsa Box: USD 953 so ADGP presents AED 3,500
-- (3.6725 peg, rounded up to the next 25 dirhams).

update public.packages
set
  trade_price = 953,
  wix_retail_price = 953
where id in (
  'abudhabi-skybridge-terrace-saturday-2026',
  'abudhabi-marsa-box-saturday-2026'
);
