const massToKg = Object.freeze({ kg: 1, g: 0.001, t: 1000 });

export function factorFromGasComponents(components) {
  return components.reduce((total, component) => {
    const amount = Number(component.value);
    const gwp = Number(component.gwp);
    const multiplier = massToKg[component.massUnit];
    if (!Number.isFinite(amount) || amount < 0 || !Number.isFinite(gwp) || gwp <= 0 || multiplier === undefined) {
      throw new TypeError('Gas component amount, GWP, or mass unit is invalid.');
    }
    return total + amount * multiplier * gwp;
  }, 0);
}
