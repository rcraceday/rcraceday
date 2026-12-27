import { useTranslation } from "@/app/i18n/I18nContext";
import { membershipProductDescriptionMessage } from "@/app/lib/membershipClubLimits";
import {
  membershipProductDurationLabel,
} from "@/app/pages/profile/householdDriverLimits";

export default function MembershipProductOptionList({
  club,
  products,
  selectedProductId,
  onSelect,
  isProductDisabled,
  termLabelForProduct,
  termCaption,
}) {
  const { t } = useTranslation();

  if (!products?.length) return null;

  return (
    <ul className="membership-product-list">
      {products.map((product) => {
        const isSelected = selectedProductId === product.id;
        const disabled = isProductDisabled?.(product) === true;
        const termLabel = termLabelForProduct?.(product);
        const descMsg = membershipProductDescriptionMessage(product, club);

        return (
          <li key={product.id}>
            <button
              type="button"
              className={`membership-product-option${
                isSelected ? " membership-product-option--selected" : ""
              }`}
              disabled={disabled}
              onClick={() => !disabled && onSelect(product)}
            >
              <div className="membership-product-option__row">
                <span className="membership-product-option__label">
                  {membershipProductDurationLabel(product)}
                </span>
                <span className="membership-product-option__price">
                  ${product.price}
                </span>
              </div>
              {descMsg ? (
                <p className="membership-product-option__desc">
                  {t(descMsg.key, descMsg.params)}
                </p>
              ) : null}
              {termLabel && (
                <p className="membership-product-option__term">
                  {termCaption ? <span>{termCaption}</span> : null}
                  <strong>{termLabel}</strong>
                </p>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}