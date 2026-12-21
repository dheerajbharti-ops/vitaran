// ============================================================================
// ANTI-FRAUD & ANOMALY DETECTOR (IMMEDIATE MULTI-ROLE ALERTS)
// Detects: INVOICE_LOAD_MISMATCH, ODO_GAP_ALERT, SHARED_DEVICE_ALERT,
// TIMING_ANOMALY, MILEAGE_ANOMALY, PAYMENT_SHORTAGE.
// ============================================================================

export function detectTripFraudFlags(trip, allTrips = [], config = {}) {
  const antiFraud = config.antiFraud || {};
  const flags = [];

  const billingTotal =
    Number(trip.invoice_issued_14kg || 0) + Number(trip.invoice_issued_19kg || 0) + Number(trip.invoice_issued_5kg || 0);
  const godownTotal =
    Number(trip.filled_out_14kg || 0) + Number(trip.filled_out_19kg || 0) + Number(trip.filled_out_5kg || 0);

  if (billingTotal > 0 && trip.godown_out_at && billingTotal !== godownTotal) {
    flags.push({
      type: 'INVOICE_LOAD_MISMATCH',
      severity: 'CRITICAL',
      message: `Vehicle ${trip.vehicle_reg_no}: Billing issued ${billingTotal} invoices but Godown loaded ${godownTotal} filled cylinders.`,
    });
  }

  if (trip.odo_gap_flag) {
    flags.push({
      type: 'ODO_GAP_ALERT',
      severity: 'CRITICAL',
      message: `Vehicle ${trip.vehicle_reg_no}: Start Odo deviated from last recorded End Odo (${trip.odo_gap_reason || 'No reason given'}).`,
    });
  }

  if (
    trip.device_id_out &&
    trip.device_id_driver &&
    trip.device_id_out === trip.device_id_driver &&
    trip.godown_out_by !== trip.driver_id
  ) {
    flags.push({
      type: 'SHARED_DEVICE_ALERT',
      severity: 'CRITICAL',
      message: `Vehicle ${trip.vehicle_reg_no}: Godown Keeper and Driver submitted from the SAME device (${trip.device_id_driver}). Possible proxy login.`,
    });
  }

  if (trip.godown_out_at && trip.godown_in_at) {
    const outMs = new Date(trip.godown_out_at).getTime();
    const inMs = new Date(trip.godown_in_at).getTime();
    if (Number.isFinite(outMs) && Number.isFinite(inMs)) {
      const mins = (inMs - outMs) / 60000;
      if (mins < 0) {
        flags.push({
          type: 'TIMING_ANOMALY',
          severity: 'CRITICAL',
          message: `Vehicle ${trip.vehicle_reg_no}: Gate In timestamp precedes Gate Out timestamp (${Math.round(mins)} mins). Possible backdating or clock tampering.`,
        });
      } else if (mins < 15) {
        flags.push({
          type: 'TIMING_ANOMALY',
          severity: 'WARNING',
          message: `Vehicle ${trip.vehicle_reg_no}: Gate Out to Gate In duration only ${Math.round(mins)} mins (<15 min threshold). Possible batch entry.`,
        });
      }
    }
  }

  const fuelLitres = Number(trip.fuel_filled_litres);
  const hasStartOdo = trip.start_odometer_km !== null && trip.start_odometer_km !== undefined && trip.start_odometer_km !== '';
  const hasEndOdo = trip.end_odometer_km !== null && trip.end_odometer_km !== undefined && trip.end_odometer_km !== '';
  if (Number.isFinite(fuelLitres) && fuelLitres > 0 && hasStartOdo && hasEndOdo) {
    const startOdo = Number(trip.start_odometer_km);
    const endOdo = Number(trip.end_odometer_km);
    if (Number.isFinite(startOdo) && Number.isFinite(endOdo) && endOdo > startOdo) {
      const dist = endOdo - startOdo;
      const kml = dist / fuelLitres;
      const vehiclePast = allTrips.filter((t) => {
        const pFuel = Number(t.fuel_filled_litres);
        const pStartOk = t.start_odometer_km !== null && t.start_odometer_km !== undefined && t.start_odometer_km !== '';
        const pEndOk = t.end_odometer_km !== null && t.end_odometer_km !== undefined && t.end_odometer_km !== '';
        if (!pStartOk || !pEndOk || !Number.isFinite(pFuel) || pFuel <= 0) return false;
        return (
          t.vehicle_reg_no === trip.vehicle_reg_no &&
          t.trip_id !== trip.trip_id &&
          Number(t.end_odometer_km) > Number(t.start_odometer_km)
        );
      });
      if (vehiclePast.length >= 2) {
        const avgKml =
          vehiclePast.reduce(
            (acc, t) => acc + (Number(t.end_odometer_km) - Number(t.start_odometer_km)) / Number(t.fuel_filled_litres),
            0
          ) / vehiclePast.length;
        if (avgKml > 0) {
          const pctDiff = (Math.abs(kml - avgKml) / avgKml) * 100;
          const maxPct = Number(antiFraud.mileageAnomalyPct ?? 20);
          if (Number.isFinite(pctDiff) && pctDiff > maxPct) {
            flags.push({
              type: 'MILEAGE_ANOMALY',
              severity: 'WARNING',
              message: `Vehicle ${trip.vehicle_reg_no}: Fuel avg ${kml.toFixed(1)} KM/L deviates ${pctDiff.toFixed(0)}% from rolling average (${avgKml.toFixed(1)} KM/L).`,
            });
          }
        }
      }
    }
  }

  if (trip.billing_in_at && Number(trip.payment_variance_inr || 0) < -5) {
    flags.push({
      type: 'PAYMENT_SHORTAGE',
      severity: 'CRITICAL',
      message: `Vehicle ${trip.vehicle_reg_no}: Billing tally shows ₹${Math.abs(Number(trip.payment_variance_inr)).toFixed(2)} SHORTAGE vs expected delivered sales.`,
    });
  }

  return flags;
}
