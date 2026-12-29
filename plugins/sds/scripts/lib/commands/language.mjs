import { SdsError } from '../errors.mjs';
import { DEFAULT_LANGUAGE, isLanguage, LANGUAGES, readChosenLanguage, TERMS } from '../language.mjs';
import { createRegistry, loadRegistry, saveRegistry } from '../registry.mjs';
import { succeed } from './shared.mjs';

const USAGE = `language [${LANGUAGES.join('|')}]`;

/** @param {'en' | 'uk' | 'ru'} language */
const describeTerms = (language) => {
  const terms = TERMS[language];
  return `«${terms.takeQuestion}» ${terms.takeOption} / ${terms.skipOption}, «${terms.startQuestion}» ${terms.startOption} / ${terms.stopOption}, «${terms.findingQuestion}» … / ${terms.leaveOption}, ${terms.problem} / ${terms.consequences} (${terms.gives}) / ${terms.how}`;
};

/**
 * The plugin's language on this machine. Without an argument shows it (English while none is chosen); with en, uk or
 * ru keeps it as `language` in registry.json, creating the registry if this machine has none yet.
 * @param {import('./shared.mjs').CommandContext} context
 */
export const runLanguage = (context) => {
  const [wanted, ...rest] = context.positionals;
  if (rest.length > 0) throw new SdsError(`Usage: ${USAGE}`);
  const { registryPath } = context.locations;
  if (wanted === undefined) {
    const chosen = readChosenLanguage(registryPath);
    return chosen === null
      ? succeed(`Language: ${DEFAULT_LANGUAGE} (default, not chosen yet): ${describeTerms(DEFAULT_LANGUAGE)}`)
      : succeed(`Language: ${chosen}: ${describeTerms(chosen)}`);
  }
  if (!isLanguage(wanted)) throw new SdsError(`Unknown language "${wanted}": choose one of ${LANGUAGES.join(', ')}.`);
  const read = loadRegistry(registryPath);
  if (read.status === 'invalid') throw new SdsError(`${registryPath} cannot be read (${read.error}); nothing was changed.`);
  const registry = read.status === 'ok' ? read.registry : createRegistry();
  saveRegistry(registryPath, { ...registry, language: wanted });
  return succeed(`Language set to ${wanted}: ${describeTerms(wanted)}`);
};
