export const PORTAL_PRICING = {
  Indian: {
    apcBase: 699,
    apcCo: 399,
    bookBase: 999,
    bookCo: 859,
  },
  Foreign: {
    apcBase: 2599,
    apcCo: 2099,
    bookBase: 2599,
    bookCo: 2099,
  },
};

export const INTERNATIONAL_POSTAGE_INR = 1000;

export function getEffectiveNationality(paper) {
  if (paper?.effectiveNationality === 'Foreign') return 'Foreign';
  if (paper?.effectiveNationality === 'Indian') return 'Indian';

  const firstNat = (paper?.authors?.[0]?.nationality || 'India').toString().trim().toLowerCase();
  return firstNat === 'india' || firstNat === 'indian' ? 'Indian' : 'Foreign';
}

export function calculatePaperOrderPricing({
  paper,
  includeApc = true,
  hardcopyCount = 0,
  deliveryCountry = 'India',
  shippingAddresses = null,
  sameAddress = true,
}) {
  const totalAuthors = Math.max(1, paper?.authors?.length || 1);
  const alreadyOrderedBooks = Math.max(0, Number(paper?.hardcopyOrderedCount) || 0);
  const remainingBookAllowance = Math.max(0, totalAuthors - alreadyOrderedBooks);
  const nationalityTier = getEffectiveNationality(paper);
  const rates = PORTAL_PRICING[nationalityTier];

  const cleanHardcopyCount = Math.max(
    0,
    Math.min(remainingBookAllowance, Number(hardcopyCount) || 0)
  );
  const shouldChargeApc = Boolean(includeApc) && !paper?.apcPaid;

  const apcAmount = shouldChargeApc
    ? rates.apcBase + (totalAuthors - 1) * rates.apcCo
    : 0;

  let hardcopyAmount = 0;
  if (cleanHardcopyCount > 0) {
    if (alreadyOrderedBooks > 0) {
      hardcopyAmount = cleanHardcopyCount * rates.bookCo;
    } else {
      hardcopyAmount = rates.bookBase + (cleanHardcopyCount - 1) * rates.bookCo;
    }
  }

  const isOutsideIndiaCountry = (country) => {
    const norm = (country || 'India').toString().trim().toLowerCase();
    return !['india', 'indian'].includes(norm);
  };

  let postageAmount = 0;
  let internationalBooksCount = 0;
  if (cleanHardcopyCount > 0) {
    if (Array.isArray(shippingAddresses) && shippingAddresses.length > 0) {
      if (sameAddress) {
        internationalBooksCount = isOutsideIndiaCountry(shippingAddresses[0]?.country)
          ? cleanHardcopyCount
          : 0;
      } else {
        internationalBooksCount = shippingAddresses
          .slice(0, cleanHardcopyCount)
          .filter((addr) => isOutsideIndiaCountry(addr?.country)).length;
      }
    } else {
      internationalBooksCount = isOutsideIndiaCountry(deliveryCountry)
        ? cleanHardcopyCount
        : 0;
    }
    postageAmount = internationalBooksCount * INTERNATIONAL_POSTAGE_INR;
  }

  const totalAmount = apcAmount + hardcopyAmount + postageAmount;

  return {
    nationalityTier,
    totalAuthors,
    hardcopyCount: cleanHardcopyCount,
    internationalBooksCount,
    shouldChargeApc,
    apcAmount,
    hardcopyAmount,
    postageAmount,
    totalAmount,
    currency: 'INR',
  };
}
