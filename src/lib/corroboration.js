// ============================================================================
// 4-WAY TRIP CORROBORATION ENGINE (BILLING + GODOWN + DRIVER + PAYMENT)
// ============================================================================

const toNumOrNull = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
};

export function evaluateTripCorroboration(trip) {
  const godownFilledOut =
    Number(trip.filled_out_14kg || 0) + Number(trip.filled_out_19kg || 0) + Number(trip.filled_out_5kg || 0);
  const billingIssuedTotal =
    Number(trip.invoice_issued_14kg || 0) + Number(trip.invoice_issued_19kg || 0) + Number(trip.invoice_issued_5kg || 0);

  const driverLoaded = toNumOrNull(trip.driver_loaded_confirmed);
  const driverDelivered = toNumOrNull(trip.delivered_count);
  const driverUndelivered = toNumOrNull(trip.undelivered_count);
  const driverEmptyReturned = toNumOrNull(trip.driver_empty_returned);
  const driverDefectiveReturned = toNumOrNull(trip.driver_defective_returned);

  const godownEmptyReturned = toNumOrNull(trip.godown_empty_returned);
  const godownUndelivered = toNumOrNull(trip.godown_undelivered_filled_returned);
  const godownDefectiveReturned = toNumOrNull(trip.godown_defective_returned);

  const billingReturned = toNumOrNull(trip.billing_returned_invoices);

  const variances = [];
  const waitingFor = [];

  if (!trip.godown_out_at) waitingFor.push('Godown Gate Out');
  if (driverLoaded === null || !trip.driver_submitted_at) waitingFor.push('Driver Close Trip');
  if (!trip.godown_in_at) waitingFor.push('Godown Gate In');

  if (billingIssuedTotal > 0 && trip.godown_out_at && billingIssuedTotal !== godownFilledOut) {
    variances.push(`Billing Issued (${billingIssuedTotal}) != Godown Filled Out (${godownFilledOut})`);
  }

  if (trip.godown_out_at && driverLoaded !== null && godownFilledOut !== driverLoaded) {
    variances.push(`Godown Filled Out (${godownFilledOut}) != Driver Loaded (${driverLoaded})`);
  }

  if (
    driverLoaded !== null &&
    driverDelivered !== null &&
    driverUndelivered !== null &&
    driverDelivered + driverUndelivered !== driverLoaded
  ) {
    variances.push(
      `DRIVER_TALLY_MISMATCH: Delivered (${driverDelivered}) + Undelivered (${driverUndelivered}) != Driver Loaded (${driverLoaded})`
    );
  }

  if (trip.driver_submitted_at && trip.godown_in_at) {
    if (driverEmptyReturned === null || godownEmptyReturned === null) {
      variances.push(
        `Empty Return Count Missing: Driver (${driverEmptyReturned ?? 'null'}) vs Godown (${godownEmptyReturned ?? 'null'})`
      );
    } else if (driverUndelivered !== null && godownUndelivered !== null) {
      const driverTotalReturns = driverEmptyReturned + driverUndelivered;
      const godownTotalReturns = godownEmptyReturned + godownUndelivered;
      if (driverTotalReturns !== godownTotalReturns) {
        variances.push(
          `Godown Total Returns (${godownTotalReturns}: ${godownEmptyReturned} Empty + ${godownUndelivered} Filled) != Driver Returns (${driverTotalReturns}: ${driverEmptyReturned} Empty + ${driverUndelivered} Undelivered)`
        );
      }
      if (godownUndelivered !== driverUndelivered) {
        variances.push(`Undelivered Filled Variance: Godown (${godownUndelivered}) vs Driver (${driverUndelivered})`);
      }
    } else if (driverUndelivered === null || godownUndelivered === null) {
      variances.push(
        `Undelivered Count Missing: Driver (${driverUndelivered ?? 'null'}) vs Godown (${godownUndelivered ?? 'null'})`
      );
    }

    if (billingReturned !== null && driverUndelivered !== null && billingReturned !== driverUndelivered) {
      variances.push(`Billing Returned Invoices (${billingReturned}) != Driver Undelivered (${driverUndelivered})`);
    }
  }

  if (
    driverDefectiveReturned !== null &&
    godownDefectiveReturned !== null &&
    driverDefectiveReturned !== godownDefectiveReturned
  ) {
    variances.push(
      `Defective Cylinder Variance: Driver (${driverDefectiveReturned}) != Godown (${godownDefectiveReturned})`
    );
  }

  if (trip.billing_in_at && Math.abs(Number(trip.payment_variance_inr || 0)) > 1) {
    variances.push(`Payment Tally Variance: ₹${Number(trip.payment_variance_inr).toFixed(2)}`);
  }

  let computedStatus = 'PENDING';
  if (waitingFor.length === 0) {
    computedStatus = variances.length === 0 ? 'MATCHED' : 'DISCREPANCY';
  } else if (variances.length > 0) {
    computedStatus = 'DISCREPANCY';
  }

  return {
    godownFilledOut,
    billingIssuedTotal,
    driverLoaded,
    driverDelivered,
    driverUndelivered,
    driverEmpties: driverEmptyReturned,
    driverEmptyReturned,
    driverDefectiveReturned,
    godownEmpties: godownEmptyReturned,
    godownEmptyReturned,
    godownUndelivered,
    godownDefectiveReturned,
    variances,
    waitingFor,
    computedStatus,
  };
}

// ============================================================================
// CASH ADVANCE (₹5,000 IMPREST) CORROBORATION ENGINE
// Opening Carry-Forward + Cheque Drawal - Tagged Labour - Tagged Petty Expenses
// ============================================================================
export function evaluateCashAdvanceCorroboration(
  drawal,
  agencyExpenses = [],
  stockEntries = [],
  declaredBalanceInr = null
) {
  if (!drawal) {
    return {
      hasDrawal: false,
      openingCarryForwardInr: 0,
      chequeAmountInr: 0,
      totalPoolInr: 0,
      totalPettyInr: 0,
      totalLabourInr: 0,
      totalTaggedSpentInr: 0,
      corroboratedBalanceInr: 0,
      declaredBalanceInr: null,
      varianceInr: null,
      corroborationStatus: null,
      items: [],
    };
  }

  const drawalId = drawal.drawal_id;
  const openingCarryForwardInr = Number(drawal.opening_carry_forward_inr || 0);
  const chequeAmountInr = Number(drawal.amount_inr || 0);
  const totalPoolInr = Number((openingCarryForwardInr + chequeAmountInr).toFixed(2));

  const taggedExpenses = (agencyExpenses || []).filter(
    (e) =>
      e.paid_from_cash_advance === true &&
      e.advance_drawal_id === drawalId &&
      e.status !== 'REJECTED'
  );
  const taggedLabourEntries = (stockEntries || []).filter(
    (s) =>
      s.entry_type === 'PLANT_RECEIPT' &&
      s.labour_paid_from_advance === true &&
      s.labour_advance_drawal_id === drawalId &&
      Number(s.labour_charges_inr || 0) > 0
  );

  const totalPettyInr = Number(
    taggedExpenses.reduce((sum, e) => sum + Number(e.amount_inr || 0), 0).toFixed(2)
  );
  const totalLabourInr = Number(
    taggedLabourEntries.reduce((sum, s) => sum + Number(s.labour_charges_inr || 0), 0).toFixed(2)
  );
  const totalTaggedSpentInr = Number((totalPettyInr + totalLabourInr).toFixed(2));
  const corroboratedBalanceInr = Number((totalPoolInr - totalTaggedSpentInr).toFixed(2));

  const items = [
    ...taggedLabourEntries.map((s) => ({
      id: s.entry_id,
      date: s.entry_date || '',
      createdAt: s.labour_logged_at || s.created_at || '',
      sourceType: 'LABOUR',
      category: 'UNLOADING_LABOUR',
      description: `Plant Truck Unloading (${s.challan_no || s.plant_truck_no || 'Receipt'}) — ${s.labour_remarks || 'Unloading'}`,
      voucher: s.challan_no || '',
      amount_inr: Number(s.labour_charges_inr || 0),
      paid_by_name: s.labour_logged_by_name || 'Manager / Supervisor',
      paid_by_role: s.labour_logged_by_role || 'OPS_MANAGER',
      status: s.manager_checks_completed_at ? 'STAGE2_LOCKED' : 'LOGGED',
      verified: Boolean(s.manager_checks_completed_at),
    })),
    ...taggedExpenses.map((e) => ({
      id: e.expense_id,
      date: e.expense_date || '',
      createdAt: e.created_at || '',
      sourceType: 'PETTY',
      category: e.category || 'OTHER',
      description: e.description || '',
      voucher: e.bill_voucher_no || '',
      amount_inr: Number(e.amount_inr || 0),
      paid_by_name: e.logged_by_name || 'Manager',
      paid_by_role: e.logged_by_role || 'OPS_MANAGER',
      status: e.status || (e.accounts_verified_at ? 'PENDING_HEAD' : 'PENDING_ACCOUNTS'),
      verified: Boolean(e.accounts_verified_at),
      verified_by_name: e.accounts_verified_name || null,
    })),
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));

  let parsedDeclared = null;
  let varianceInr = null;
  let corroborationStatus = null;
  if (declaredBalanceInr !== null && declaredBalanceInr !== undefined && declaredBalanceInr !== '') {
    const num = Number(declaredBalanceInr);
    if (Number.isFinite(num)) {
      parsedDeclared = Number(num.toFixed(2));
      varianceInr = Number((parsedDeclared - corroboratedBalanceInr).toFixed(2));
      corroborationStatus = Math.abs(varianceInr) <= 1 ? 'MATCHED' : 'MISMATCH';
    }
  }

  return {
    hasDrawal: true,
    drawalId,
    drawalCode: drawal.drawal_code || '',
    chequeNo: drawal.cheque_no || '',
    openingCarryForwardInr,
    chequeAmountInr,
    totalPoolInr,
    totalPettyInr,
    totalLabourInr,
    totalTaggedSpentInr,
    corroboratedBalanceInr,
    declaredBalanceInr: parsedDeclared,
    varianceInr,
    corroborationStatus,
    items,
  };
}
