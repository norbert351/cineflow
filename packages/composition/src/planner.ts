import type { CompositionPlan } from '@cineflow/shared';

/**
 * Composition planner. Defines subject placement, negative space, focus
 * direction, depth, foreground, background, and visual hierarchy per
 * scene. Follows the camera choice: close-ups favor the rule of thirds,
 * wide shots favor centered subjects with deep negative space.
 */

export interface CompositionContext {
  cameraLanguage: string;
  emotion: string;
  visualComplexity: number;
  primarySubject: string;
  location: string;
}

export function planComposition(context: CompositionContext): CompositionPlan {
  const camera = context.cameraLanguage;

  if (camera === 'close-up' || camera === 'macro') {
    return {
      subjectPlacement: 'rule-of-thirds',
      negativeSpace: 0.3,
      focusDirection: 'toward-camera',
      depth: 0.4,
      foreground: context.primarySubject,
      background: bokeh(context.location),
      visualHierarchy: 'subject dominates, background blurs',
    };
  }

  if (camera === 'wide-shot' || camera === 'extreme-wide') {
    return {
      subjectPlacement: 'center',
      negativeSpace: 0.6,
      focusDirection: 'screen-right',
      depth: 0.8,
      foreground: foregroundFrame(context.location),
      background: context.location,
      visualHierarchy: 'environment leads, subject anchored center',
    };
  }

  if (camera === 'pov' || camera === 'handheld') {
    return {
      subjectPlacement: 'center',
      negativeSpace: 0.4,
      focusDirection: 'toward-camera',
      depth: 0.5,
      foreground: context.primarySubject,
      background: context.location,
      visualHierarchy: 'subjective frame, subject leads the eye',
    };
  }

  if (camera === 'static' && (context.visualComplexity > 0.6)) {
    return {
      subjectPlacement: 'left-third',
      negativeSpace: 0.5,
      focusDirection: 'screen-right',
      depth: 0.6,
      foreground: context.primarySubject,
      background: context.location,
      visualHierarchy: 'subject left, data flows right',
    };
  }

  return {
    subjectPlacement: 'rule-of-thirds',
    negativeSpace: 0.5,
    focusDirection: 'screen-left',
    depth: 0.6,
    foreground: context.primarySubject,
    background: context.location,
    visualHierarchy: 'subject on the third, environment supports',
  };
}

function bokeh(location: string): string {
  return `soft ${location} backdrop`;
}

function foregroundFrame(location: string): string {
  return `framing arch or foreground detail of ${location}`;
}
