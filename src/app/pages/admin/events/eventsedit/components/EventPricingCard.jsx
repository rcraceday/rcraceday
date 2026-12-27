import React, { useRef } from "react";
import CMSCard from "@cms/CMSCard";
import CMSInput from "@cms/CMSInput";
import CMSToggle from "@cms/CMSToggle";
import { cmsLayout } from "@cms/layout";
import { useTranslation } from "@/app/i18n/I18nContext";
import { isPricingFreeEntry } from "@app/pages/admin/events/eventDefaults";

const MEMBERSHIP_KEYS = [
  { key: "member", label: "Member Price" },
  { key: "non_member", label: "Non‑Member Price" },
  { key: "junior", label: "Junior Price" },
];

function priceCellValue(value) {
  return value == null || value === "" ? "" : String(value);
}

function parsePriceInput(raw) {
  if (raw === "" || raw == null) return null;
  const num = Number(raw);
  if (!Number.isFinite(num)) return null;
  return Math.max(0, num);
}

export default function EventPricingCard({ event, onChange }) {
  const { t } = useTranslation();
  const pricing = event.pricing || {};
  const pricingRef = useRef(pricing);
  pricingRef.current = pricing;
  const stashedGlobalRef = useRef(null);
  const isFreeEntry = isPricingFreeEntry(pricing.global);

  const emitPricing = (updater) => {
    const base = pricingRef.current || {};
    const next = updater(base);
    pricingRef.current = next;
    onChange?.("pricing", next);
  };

  const mode = pricing.mode || "per_entry";

  const setMode = (newMode) => {
    emitPricing((p) => ({ ...p, mode: newMode }));
  };

  const update = (field, value) => {
    emitPricing((p) => ({ ...p, [field]: value }));
  };

  const updateNested = (section, field, value) => {
    emitPricing((p) => ({
      ...p,
      [section]: {
        ...(p[section] || {}),
        [field]: value,
      },
    }));
  };

  const updateClassPrice = (classId, field, value) => {
    emitPricing((p) => {
      const cp = p.class_prices || {};
      return {
        ...p,
        class_prices: {
          ...cp,
          [classId]: {
            ...(cp[classId] || {}),
            [field]: value,
          },
        },
      };
    });
  };

  const availableClasses = event.available_classes || [];

  const tierPracticeValue = (tier) =>
    tier?.practice == null || tier?.practice === "" ? "" : String(tier.practice);

  const setTierPractice = (tierKey, raw) => {
    const practice = parsePriceInput(raw);
    emitPricing((p) => {
      const tier = p.tiered?.[tierKey] || {};
      return {
        ...p,
        tiered: {
          ...(p.tiered || {}),
          [tierKey]: { ...tier, practice },
        },
      };
    });
  };

  const updateGlobalRacing = (membershipKey, raw) => {
    emitPricing((p) => {
      const global = { ...(p.global || {}) };
      const parsed = parsePriceInput(raw);
      if (parsed != null) {
        global.free = false;
        global[membershipKey] = parsed;
      } else {
        global[membershipKey] = null;
      }
      return { ...p, global };
    });
  };

  const updateGlobalPractice = (membershipKey, raw) => {
    emitPricing((p) => {
      const global = { ...(p.global || {}) };
      const practice = { ...(global.practice || {}) };
      const parsed = parsePriceInput(raw);
      practice[membershipKey] = parsed;
      if (parsed != null) global.free = false;
      return { ...p, global: { ...global, practice } };
    });
  };

  const setFreeEntry = (free) => {
    emitPricing((p) => {
      const global = p.global || {};
      if (free) {
        stashedGlobalRef.current = {
          member: global.member,
          non_member: global.non_member,
          junior: global.junior,
          practice: { ...(global.practice || {}) },
        };
        return {
          ...p,
          global: {
            ...global,
            free: true,
            member: null,
            non_member: null,
            junior: null,
            practice: { member: null, non_member: null, junior: null },
          },
        };
      }

      const stashed = stashedGlobalRef.current || {};
      return {
        ...p,
        global: {
          ...global,
          free: false,
          member: stashed.member ?? global.member ?? null,
          non_member: stashed.non_member ?? global.non_member ?? null,
          junior: stashed.junior ?? global.junior ?? null,
          practice: {
            member: stashed.practice?.member ?? global.practice?.member ?? null,
            non_member:
              stashed.practice?.non_member ?? global.practice?.non_member ?? null,
            junior: stashed.practice?.junior ?? global.practice?.junior ?? null,
          },
        },
      };
    });
  };

  const updateClassPractice = (classId, membershipKey, raw) => {
    const parsed = parsePriceInput(raw);
    emitPricing((p) => {
      const cp = p.class_prices?.[classId] || {};
      const practice = { ...(cp.practice || {}) };
      practice[membershipKey] = parsed;
      const class_prices = {
        ...(p.class_prices || {}),
        [classId]: { ...cp, practice },
      };
      return { ...p, class_prices };
    });
  };

  const renderMembershipRow = ({ values, onChangeForKey }) => (
    <div style={{ ...cmsLayout.row, width: "100%" }}>
      {MEMBERSHIP_KEYS.map(({ key, label }) => (
        <div key={key} style={{ ...cmsLayout.column, minWidth: 0 }}>
          <CMSInput
            label={label}
            type="text"
            inputMode="decimal"
            value={priceCellValue(values?.[key])}
            onChange={(v) => onChangeForKey(key, v)}
          />
        </div>
      ))}
    </div>
  );

  return (
    <CMSCard titleKey="admin.events.pricing">
      <div style={{ display: "flex", flexDirection: "column", gap: cmsLayout.spacing.lg }}>

        {/* PRICING MODE SELECTOR */}
        <CMSCard titleKey="admin.events.pricingMode">
          <CMSToggle
            labelKey="cms.perEntryPricing"
            checked={mode === "per_entry"}
            onChange={() => setMode("per_entry")}
          />
          <CMSToggle
            labelKey="cms.tieredPricing"
            checked={mode === "tiered"}
            onChange={() => setMode("tiered")}
          />
          <CMSToggle
            labelKey="cms.perClassPricing"
            checked={mode === "per_class"}
            onChange={() => setMode("per_class")}
          />
        </CMSCard>

        {/* PER ENTRY PRICING */}
        {mode === "per_entry" && (
          <CMSCard titleKey="admin.events.perEntryPricing">
            <CMSToggle
              labelKey="cms.freeEntry"
              checked={isFreeEntry}
              onChange={setFreeEntry}
            />
            {isFreeEntry && (
              <p style={{ color: "#6B7280", fontSize: 12, margin: 0 }}>
                Free entry hides prices below. Turn off Free entry or type a price to charge for
                racing.
              </p>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <strong>Racing</strong>
              {renderMembershipRow({
                values: isFreeEntry ? {} : pricing.global,
                onChangeForKey: updateGlobalRacing,
              })}
              <strong>Practice</strong>
              <div style={{ color: "#6B7280", fontSize: 12, marginTop: -4 }}>
                Leave blank for free practice entry.
              </div>
              {renderMembershipRow({
                values: isFreeEntry ? {} : pricing.global?.practice,
                onChangeForKey: updateGlobalPractice,
              })}
            </div>

            <CMSToggle
              labelKey="cms.chargePreferences"
              checked={pricing.charge_preferences || false}
              onChange={(v) => update("charge_preferences", v)}
            />
          </CMSCard>
        )}

        {/* TIERED PRICING */}
        {mode === "tiered" && (
          <CMSCard titleKey="admin.events.tiered">
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <strong>Member</strong>
              <div style={cmsLayout.row}>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.firstClass"
                    type="text"
                    inputMode="decimal"
                    value={priceCellValue(pricing.tiered?.member?.first_class)}
                    onChange={(v) =>
                      updateNested("tiered", "member", {
                        ...(pricing.tiered?.member || {}),
                        first_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.additionalClasses"
                    type="number"
                    value={priceCellValue(pricing.tiered?.member?.additional_class)}
                    onChange={(v) =>
                      updateNested("tiered", "member", {
                        ...(pricing.tiered?.member || {}),
                        additional_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.practice"
                    type="number"
                    placeholder="Free if empty"
                    value={tierPracticeValue(pricing.tiered?.member)}
                    onChange={(v) => setTierPractice("member", v)}
                  />
                </div>
              </div>

              <strong>Non‑Member</strong>
              <div style={cmsLayout.row}>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.firstClass"
                    type="number"
                    value={priceCellValue(pricing.tiered?.non_member?.first_class)}
                    onChange={(v) =>
                      updateNested("tiered", "non_member", {
                        ...(pricing.tiered?.non_member || {}),
                        first_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.additionalClasses"
                    type="number"
                    value={priceCellValue(pricing.tiered?.non_member?.additional_class)}
                    onChange={(v) =>
                      updateNested("tiered", "non_member", {
                        ...(pricing.tiered?.non_member || {}),
                        additional_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.practice"
                    type="number"
                    placeholder="Free if empty"
                    value={tierPracticeValue(pricing.tiered?.non_member)}
                    onChange={(v) => setTierPractice("non_member", v)}
                  />
                </div>
              </div>

              <strong>Junior</strong>
              <div style={cmsLayout.row}>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.firstClass"
                    type="number"
                    value={priceCellValue(pricing.tiered?.junior?.first_class)}
                    onChange={(v) =>
                      updateNested("tiered", "junior", {
                        ...(pricing.tiered?.junior || {}),
                        first_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.additionalClasses"
                    type="number"
                    value={priceCellValue(pricing.tiered?.junior?.additional_class)}
                    onChange={(v) =>
                      updateNested("tiered", "junior", {
                        ...(pricing.tiered?.junior || {}),
                        additional_class: parsePriceInput(v),
                      })
                    }
                  />
                </div>
                <div style={cmsLayout.column}>
                  <CMSInput
                    labelKey="cms.practice"
                    type="number"
                    placeholder="Free if empty"
                    value={tierPracticeValue(pricing.tiered?.junior)}
                    onChange={(v) => setTierPractice("junior", v)}
                  />
                </div>
              </div>
            </div>

            <CMSToggle
              labelKey="cms.chargePreferences"
              checked={pricing.charge_preferences || false}
              onChange={(v) => update("charge_preferences", v)}
            />
          </CMSCard>
        )}

        {/* PER CLASS PRICING */}
        {mode === "per_class" && (
          <CMSCard titleKey="admin.events.perClassOverrides">
            {availableClasses.length === 0 && (
              <div>No classes available for this event.</div>
            )}

            {availableClasses.map((cls) => {
              const cp = pricing.class_prices?.[cls.id] || {};
              return (
                <CMSCard key={cls.id} title={cls.name}>
                  <CMSToggle
                    labelKey="cms.freeForClass"
                    checked={cp.free || false}
                    onChange={(v) => updateClassPrice(cls.id, "free", v)}
                  />

                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <strong>Racing</strong>
                    {!cp.free &&
                      renderMembershipRow({
                        values: cp,
                        onChangeForKey: (key, raw) =>
                          updateClassPrice(cls.id, key, parsePriceInput(raw)),
                      })}
                    {cp.free && (
                      <div style={{ color: "#6B7280", fontSize: 13 }}>
                        Racing is free for this class.
                      </div>
                    )}
                    <strong>Practice</strong>
                    <div style={{ color: "#6B7280", fontSize: 12, marginTop: -4 }}>
                      Leave blank for free practice in this class.
                    </div>
                    {renderMembershipRow({
                      values: cp.practice,
                      onChangeForKey: (key, raw) =>
                        updateClassPractice(cls.id, key, raw),
                    })}
                  </div>
                </CMSCard>
              );
            })}

            <CMSToggle
              labelKey="cms.chargePreferences"
              checked={pricing.charge_preferences || false}
              onChange={(v) => update("charge_preferences", v)}
            />
          </CMSCard>
        )}

        {/* LATE FEE */}
        {event.late_entries_enabled && (
          <CMSCard titleKey="admin.events.lateFee">
            <CMSInput
              labelKey="cms.lateFee"
              type="number"
              value={priceCellValue(pricing.late_fee)}
              onChange={(v) => update("late_fee", parsePriceInput(v))}
            />
          </CMSCard>
        )}
      </div>
    </CMSCard>
  );
}
