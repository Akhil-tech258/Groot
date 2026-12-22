import type { WebsiteStatus } from '../data/leadTypes.ts';
import type { LeadStage, ReplyType } from './stageRules.ts';

export interface CallOutlineSection {
  id: string;
  title: string;
  body: string;
}

export interface CallOutlineContext {
  name: string;
  ownerName?: string | null;
  category: string;
  area?: string | null;
  websiteStatus: WebsiteStatus;
  website?: string | null;
  stage: LeadStage;
  latestReply: ReplyType | null;
  hasSentMessage: boolean;
}

function greetingName(ctx: CallOutlineContext): string {
  const owner = ctx.ownerName?.trim();
  return owner ? owner : 'there';
}

function businessWhere(ctx: CallOutlineContext): string {
  const area = ctx.area?.trim();
  return area ? `${ctx.name} in ${area}` : ctx.name;
}

function buildSituationBody(ctx: CallOutlineContext): string {
  if (ctx.websiteStatus === 'no_website') {
    return `${ctx.name} does not have a website yet. Customers looking online can find a phone listing or social page, not a single place with your details and services.`;
  }
  if (ctx.websiteStatus === 'has_website') {
    const site = ctx.website?.trim();
    return site
      ? `${ctx.name} already lists ${site}. Ask whether it works well on phones and brings in direct inquiries, or if anything needs updating.`
      : `${ctx.name} already has a website listed. Ask how it is working for them and whether anything feels out of date.`;
  }
  return `No website was listed for ${ctx.name} when we found it. Confirm first whether they already have one before pitching a build.`;
}

function buildWhyCalling(ctx: CallOutlineContext): string {
  if (ctx.latestReply === 'call_me_later') {
    return `You asked me to call back about the website note I sent for ${ctx.name}. I am following up as promised.`;
  }
  if (ctx.latestReply === 'asking_for_price') {
    return `Following up on your question about pricing for ${ctx.name}, so I can give you a clear number based on what you actually need.`;
  }
  if (ctx.stage === 'prototype_sent') {
    return `Checking in on the sample layout I sent over for ${ctx.name} and hearing your honest feedback.`;
  }
  if (ctx.stage === 'proposal_sent') {
    return `Checking in on the proposal for ${ctx.name} to answer any questions on scope, cost, or timing.`;
  }
  if (ctx.latestReply === 'interested' || ctx.stage === 'interested') {
    return `Following up since you were open to seeing a simple website option for ${ctx.name}.`;
  }
  if (ctx.hasSentMessage) {
    return `I sent a short message earlier about a website for ${businessWhere(ctx)} and wanted to follow up briefly.`;
  }
  return `I found ${businessWhere(ctx)} while looking at local ${ctx.category.toLowerCase()} businesses and wanted to share a simple website idea.`;
}

function buildOffer(ctx: CallOutlineContext): string {
  if (ctx.stage === 'prototype_sent') {
    return 'Offer to adjust colors, photos, wording, or contact buttons based on what they want customers to do first.';
  }
  if (ctx.stage === 'proposal_sent') {
    return 'Walk through what is included, how long it takes, and how handover works once approved.';
  }
  return `A clean, mobile-friendly site for ${ctx.name} with your services, photos, hours, location, and direct contact links. No fluff, built to load fast on phones.`;
}

function buildQuestions(ctx: CallOutlineContext): string {
  if (ctx.stage === 'prototype_sent') {
    return 'What feels right about the layout? Is anything missing that customers ask you often? Who updates your hours or menu?';
  }
  if (ctx.stage === 'proposal_sent') {
    return 'Does the scope match what you need right now? Are there any open questions about cost or launch timing?';
  }
  if (ctx.websiteStatus === 'has_website') {
    return 'Do customers find your current site helpful on mobile? Is anything hard to update or missing right now?';
  }
  return 'How do most new customers find you today? What are the top two things people ask before visiting or booking? If you had a simple site, what should it show first?';
}

function buildPriceHandling(ctx: CallOutlineContext): string {
  const category = ctx.category.toLowerCase();
  if (ctx.latestReply === 'asking_for_price') {
    return `Acknowledge the question first: price depends on how many pages and features a ${category} site needs. Share your starting range clearly, ask what must be on the site, and offer to send a written quote after the call.`;
  }
  return 'Keep it direct: cost depends on page count and features. Give a simple starting range, explain what is included, and avoid locking a final number before confirming their list.';
}

function buildClosing(ctx: CallOutlineContext): string {
  if (ctx.stage === 'prototype_sent') {
    return 'Agree on one concrete next step: collect any changes and confirm when to send a simple written quote.';
  }
  if (ctx.stage === 'proposal_sent') {
    return 'Confirm whether they want to move forward, adjust scope, or pick a date to check back in.';
  }
  if (ctx.latestReply === 'interested' || ctx.stage === 'interested') {
    return 'Confirm what info or photos you need and set a clear day to share a first sample layout.';
  }
  if (ctx.stage === 'lost' || ctx.latestReply === 'not_interested') {
    return 'Thank them for their time and leave the door open if they need a site later. Do not push.';
  }
  return 'Suggest a small next step: sending a quick example layout over WhatsApp or email, and ask which day suits to check back.';
}

// Rule-based talking outline (zero paid AI): adapts wording and section order to stage and last reply.
export function buildCallTalkingOutline(ctx: CallOutlineContext): CallOutlineSection[] {
  const opening: CallOutlineSection = {
    id: 'opening',
    title: 'Opening',
    body: `Hi ${greetingName(ctx)}, this is a quick call about ${ctx.name}. Do you have two minutes right now?`,
  };
  const whyCalling: CallOutlineSection = {
    id: 'why_calling',
    title: 'Why I am calling',
    body: buildWhyCalling(ctx),
  };
  const situation: CallOutlineSection = {
    id: 'situation',
    title: 'Their situation',
    body: buildSituationBody(ctx),
  };
  const offer: CallOutlineSection = {
    id: 'offer',
    title: 'What I can offer',
    body: buildOffer(ctx),
  };
  const questions: CallOutlineSection = {
    id: 'questions',
    title: 'Questions to ask',
    body: buildQuestions(ctx),
  };
  const price: CallOutlineSection = {
    id: 'price',
    title: 'Handling price questions',
    body: buildPriceHandling(ctx),
  };
  const closing: CallOutlineSection = {
    id: 'closing',
    title: 'Closing with a next step',
    body: buildClosing(ctx),
  };

  // Prioritize the section that matters most for the lead's latest reply or stage.
  if (ctx.latestReply === 'asking_for_price') {
    return [price, opening, whyCalling, questions, offer, situation, closing];
  }
  if (ctx.latestReply === 'interested' || ctx.stage === 'interested') {
    return [opening, whyCalling, offer, questions, situation, price, closing];
  }
  if (ctx.stage === 'proposal_sent') {
    return [opening, whyCalling, price, questions, offer, situation, closing];
  }
  if (ctx.stage === 'prototype_sent') {
    return [opening, whyCalling, questions, offer, price, situation, closing];
  }
  return [opening, whyCalling, situation, offer, questions, price, closing];
}
