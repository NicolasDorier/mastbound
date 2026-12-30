# Design

Mastbound follows the [BTCPay Server Design System](https://github.com/btcpayserver/btcpayserver-design)
for typography, colors, spacing, form controls, and cards. Both the settings
and blocking pages load all styles and fonts locally.

## Styles and fonts

- [btcpay-tokens.css](../extension/vendor/btcpay-tokens.css) adapts the required
  tokens from upstream commit `7ab2b7179474a439c0166fa3ff9bbe8333069775` (MIT).
  The full Bootstrap bundle is unnecessary.
- [btcpay-toggle.css](../extension/vendor/btcpay-toggle.css) defines the toggles.
  [style.css](../extension/style.css) covers the other components.
- Open Sans Latin weights 400, 600, and 700 come from
  [`@fontsource/open-sans@5.2.7`](https://www.npmjs.com/package/@fontsource/open-sans/v/5.2.7)
  under the SIL Open Font License. Licenses are included alongside the assets.

## Regenerate browser icons

After editing [logo.svg](../extension/icons/logo.svg), run these commands from
the repository root with `rsvg-convert` and ImageMagick installed:

```sh
for size in 16 32 48 128; do
  rsvg-convert -w "$size" -o "extension/icons/icon-$size.png" extension/icons/logo.svg
done
for size in 16 32; do
  magick "extension/icons/icon-$size.png" -colorspace Gray -colorspace sRGB -strip "PNG32:extension/icons/idle-$size.png"
done
```
