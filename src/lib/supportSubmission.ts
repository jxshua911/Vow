export type SupportSubmissionOutcome = {
  status: 'success' | 'saved' | 'error';
  message: string;
  clearForm: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function supportSubmissionOutcome(
  response: unknown,
  httpStatus?: number,
): SupportSubmissionOutcome {
  if (httpStatus === 429) {
    return {
      status: 'error',
      message: 'You can send one support request per hour. Please wait before submitting another.',
      clearForm: false,
    };
  }

  const result = isRecord(response) ? response : {};
  if (result.error === 'Please enter a message before submitting.') {
    return { status: 'error', message: 'Please enter a message before submitting.', clearForm: false };
  }
  if (result.error === 'Please enter a valid reply email address.') {
    return { status: 'error', message: 'Please enter a valid email address.', clearForm: false };
  }

  if (result.persisted !== true) {
    return { status: 'error', message: "We couldn't submit your request. Please try again.", clearForm: false };
  }

  const acceptedStatuses = ['accepted', 'delivered', 'delivery_delayed'];
  if (result.accepted === true && acceptedStatuses.includes(String(result.delivery_status))) {
    return {
      status: 'success',
      message: "Your request has been submitted. We'll get back to you.",
      clearForm: true,
    };
  }

  if (result.delivery_configured === false) {
    return {
      status: 'saved',
      message: 'Your request has been saved, but email notifications are temporarily unavailable.',
      clearForm: true,
    };
  }

  if (result.delivery_status === 'failed') {
    return {
      status: 'saved',
      message: "Your request has been saved, but email delivery failed. You don't need to submit it again.",
      clearForm: true,
    };
  }

  return {
    status: 'saved',
    message: "Your request has been saved, but we couldn't confirm email delivery. You don't need to submit it again.",
    clearForm: true,
  };
}
