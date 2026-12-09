import { RESUME_BILINGUAL_WORD_PRICE, RESUME_WORD_PRICE, resumeLanguagePrice } from '../utils/resumePricing';
import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useAppContext } from '../AppContext';
import { cn } from '../cn';
import { UrgencyGrid } from '../components/UrgencyGrid';

export function ResumeFormFieldsView() {
  const { state, setState, appLanguage } = useAppContext();
  const templateOptions = ['L1', 'ASAL', 'CUSTOM'] as const;

  const isMulti = (state.resumeLangs || []).length > 1;

  const toggleResumeLang = (lang: string) => {
    setState(prev => {
      let nextLangs = [...(prev.resumeLangs || [])];
      if (nextLangs.includes(lang)) {
        if (nextLangs.length > 1) {
          nextLangs = nextLangs.filter(l => l !== lang);
        }
      } else {
        nextLangs.push(lang);
      }
      return {
        ...prev,
        resumeLangs: nextLangs,
        addons: nextLangs.length === 1 ? (prev.addons || []).filter(a => a !== 'Soft Copy Dua Bahasa') : prev.addons,
      };
    });
  };

  const toggleAddon = (addon: string) => {
    setState(prev => {
      let nextAddons = [...(prev.addons || [])];
      if (nextAddons.includes(addon)) {
        nextAddons = nextAddons.filter(a => a !== addon);
      } else {
        if (addon === 'Soft Copy Word') nextAddons = nextAddons.filter(a => a !== 'Soft Copy Dua Bahasa');
        if (addon === 'Soft Copy Dua Bahasa') nextAddons = nextAddons.filter(a => a !== 'Soft Copy Word');
        nextAddons.push(addon);
      }
      return { ...prev, addons: nextAddons };
    });
  };

  const toggleClLang = (lang: string) => {
    setState(prev => {
      let nextLangs = [...(prev.clLangs || [])];
      if (nextLangs.includes(lang)) {
        if (nextLangs.length > 1) nextLangs = nextLangs.filter(l => l !== lang);
      } else {
        nextLangs.push(lang);
      }
      return { ...prev, clLangs: nextLangs };
    });
  };

  // Sync softcopy/CL lang when not multi
  React.useEffect(() => {
    if (!isMulti && (state.resumeLangs || []).length > 0) {
      const firstLang = state.resumeLangs?.[0] || '';
      const firstClLang = state.clLangs?.[0] || '';
      const clLangsLen = (state.clLangs || []).length;
      if (state.softcopyLang !== firstLang || firstClLang !== firstLang || clLangsLen > 1) {
        setState(prev => ({
          ...prev,
          softcopyLang: firstLang,
          clLangs: [firstLang],
          addons: (prev.addons || []).filter(a => a !== "Soft Copy Dua Bahasa")
        }));
      }
    }
  }, [isMulti, state.resumeLangs, state.softcopyLang, state.clLangs, setState]);

  return (
    <div className="flex flex-col px-3 pt-2 pb-1 gap-2 sm:p-5 sm:gap-4">
      <section>
        <h2 className="text-xs font-black uppercase tracking-widest mb-1.5 text-gray-400">{appLanguage === 'ms' ? 'Pilihan Pakej' : 'Package Option'}</h2>
        <UrgencyGrid mode={state.isEditMode ? 'edit' : 'new'} compact />
      </section>

      {!state.isEditMode && (
        <section>
          <h2 className="text-xs font-black uppercase tracking-widest mb-1.5 text-gray-400">{appLanguage === 'ms' ? 'Bahasa Resume' : 'Resume Language'}</h2>
          <div className="flex bg-surface p-0.5 rounded-xl min-h-12 gap-1.5">
            {['Melayu', 'English'].map(lang => (
              <button 
                key={lang}
                type="button"
                aria-pressed={state.resumeLangs.includes(lang)}
                onClick={() => toggleResumeLang(lang)}
                className={cn(
                  "flex-1 rounded-lg sm:rounded-[10px] font-bold transition-all text-xs sm:text-sm",
                  state.resumeLangs.includes(lang) ? "bg-[#1C1C1E] text-white shadow-sm transform scale-[1.01]" : "text-text active:bg-gray-200"
                )}
              >
                {lang}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-subtext">{appLanguage === 'ms' ? '2 bahasa' : 'Two languages'}: +RM{resumeLanguagePrice(state.urgency)}</p>
        </section>
      )}

      {!state.isEditMode && (
        <section>
          <h2 className="text-xs font-black uppercase tracking-widest mb-1.5 text-gray-400">{appLanguage === 'ms' ? 'Add-ons (Pilihan)' : 'Add-ons (Optional)'}</h2>
          <div className="grid grid-cols-3 items-start gap-1.5">
            
            {/* Soft Copy Word */}
            <div className={cn("min-w-0 space-y-1.5", isMulti && state.addons.includes('Soft Copy Word') && "col-span-3")}>
              <button 
                type="button" aria-pressed={state.addons.includes('Soft Copy Word')}
                onClick={() => toggleAddon('Soft Copy Word')}
                className={cn(
                  "w-full min-h-11 px-1.5 py-1.5 rounded-xl flex gap-1 justify-center items-center transition-colors border border-transparent text-center",
                  state.addons.includes('Soft Copy Word') ? "bg-primary text-white shadow-md font-bold" : "bg-surface font-semibold text-text"
                )}
              >
                <span className="text-xs leading-tight sm:text-sm">Word <span className="block sm:inline">(+RM{RESUME_WORD_PRICE})</span></span>
                <CheckCircle2 className={cn("w-4 h-4 shrink-0 transition-opacity", state.addons.includes('Soft Copy Word') ? "opacity-100" : "opacity-20")} />
              </button>
              {state.addons.includes('Soft Copy Word') && isMulti && (
                <div className="p-4 bg-surface rounded-xl border border-primary/20 space-y-3 shadow-inner">
                  <p className="text-xs font-bold text-primary tracking-tight">{appLanguage === 'ms' ? 'Pilih Bahasa Soft Copy:' : 'Choose Soft Copy Language:'}</p>
                  <div className="flex gap-2">
                    {['Melayu', 'English'].map(lang => (
                      <button 
                        key={lang}
                        onClick={() => setState(prev => ({...prev, softcopyLang: lang}))}
                        className={cn(
                          "flex-1 py-2 rounded-lg font-bold border border-transparent transition-all text-xs",
                          state.softcopyLang === lang ? "bg-primary text-white shadow-sm" : "bg-white text-text shadow-xs"
                        )}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Cover Letter */}
            <div className={cn("min-w-0 space-y-1.5", isMulti && state.addons.includes('Cover Letter') && "col-span-3")}>
              <button 
                type="button" aria-pressed={state.addons.includes('Cover Letter')}
                onClick={() => toggleAddon('Cover Letter')}
                className={cn(
                  "w-full min-h-11 px-1.5 py-1.5 rounded-xl flex gap-1 justify-center items-center transition-colors border border-transparent text-center",
                  state.addons.includes('Cover Letter') ? "bg-primary text-white shadow-md font-bold" : "bg-surface font-semibold text-text"
                )}
              >
                <span className="text-xs leading-tight sm:text-sm">Cover Letter</span>
                <CheckCircle2 className={cn("w-4 h-4 shrink-0 transition-opacity", state.addons.includes('Cover Letter') ? "opacity-100" : "opacity-20")} />
              </button>
              {state.addons.includes('Cover Letter') && isMulti && (
                <div className="p-4 bg-surface rounded-xl border border-primary/20 space-y-3 shadow-inner">
                  <p className="text-xs font-bold text-primary tracking-tight">{appLanguage === 'ms' ? 'Pilih Bahasa Cover Letter:' : 'Choose Cover Letter Language:'}</p>
                  <div className="flex gap-2">
                    {['Melayu', 'English'].map(lang => (
                      <button 
                        key={lang}
                        onClick={() => toggleClLang(lang)}
                        className={cn(
                          "flex-1 py-2 rounded-lg font-bold border border-transparent transition-all text-xs",
                          state.clLangs.includes(lang) ? "bg-primary text-white shadow-sm" : "bg-white text-text shadow-xs"
                        )}
                      >
                        {lang}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Custom Addon */}
            <div className={cn("min-w-0 space-y-1.5", state.addons.includes('Custom') && "col-span-3")}>
              <button 
                type="button" aria-pressed={state.addons.includes('Custom')}
                onClick={() => toggleAddon('Custom')}
                className={cn(
                  "w-full min-h-11 px-1.5 py-1.5 rounded-xl flex gap-1 justify-center items-center transition-colors border border-transparent text-center",
                  state.addons.includes('Custom') ? "bg-primary text-white shadow-md font-bold" : "bg-surface font-semibold text-text"
                )}
              >
                <span className="text-xs leading-tight sm:text-sm">{appLanguage === 'ms' ? 'Add-on Custom' : 'Custom Add-on'}</span>
                <CheckCircle2 className={cn("w-4 h-4 shrink-0 transition-opacity", state.addons.includes('Custom') ? "opacity-100" : "opacity-20")} />
              </button>
              {state.addons.includes('Custom') && (
                <div className="pt-0.5">
                  <input 
                    type="text" 
                    value={state.customDoc} 
                    onChange={(e) => setState(prev => ({...prev, customDoc: e.target.value}))}
                    placeholder={appLanguage === 'ms' ? 'Apa yang anda perlukan?' : 'What do you need?'}
                    className="w-full bg-surface border-2 border-transparent rounded-xl h-[46px] px-4 focus:outline-none focus:border-primary font-bold text-text shadow-inner transition-all select-text text-sm"
                  />
                </div>
              )}
            </div>
            
            {/* Dua Bahasa */}
            {isMulti && (
              <button 
                  type="button" aria-pressed={state.addons.includes('Soft Copy Dua Bahasa')}
                onClick={() => toggleAddon('Soft Copy Dua Bahasa')}
                  className={cn(
                    "col-span-3 w-full min-h-11 px-1.5 py-1.5 rounded-xl flex gap-1 justify-center items-center transition-colors border border-transparent text-center",
                    state.addons.includes('Soft Copy Dua Bahasa') ? "bg-primary text-white shadow-md font-bold" : "bg-surface font-semibold text-text"
                  )}
                >
                  <span className="text-xs sm:text-sm">{appLanguage === 'ms' ? '2 bahasa + Word untuk kedua-dua versi' : 'Two languages + both Word files'} (+RM{RESUME_BILINGUAL_WORD_PRICE})</span>
                  <CheckCircle2 className={cn("w-4 h-4 shrink-0 transition-opacity", state.addons.includes('Soft Copy Dua Bahasa') ? "opacity-100" : "opacity-20")} />
              </button>
            )}

          </div>
        </section>
      )}

      <section>
        <label htmlFor="resume-template" className="block text-xs font-black uppercase tracking-widest mb-1.5 text-gray-400">
          {appLanguage === 'ms' ? 'Template Resume' : 'Résumé Template'}
        </label>
        <div className="grid grid-cols-3 gap-1.5 mb-1.5" role="group" aria-label={appLanguage === 'ms' ? 'Pilihan template' : 'Template shortcuts'}>
          {templateOptions.map((option) => {
            const selected = state.template.trim().toUpperCase() === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                onClick={() => setState(prev => ({ ...prev, template: option }))}
                className={cn(
                  'min-h-11 rounded-xl px-2 text-xs font-bold transition-colors',
                  selected ? 'bg-primary text-white' : 'bg-surface text-text'
                )}
              >
                {option === 'L1' ? option : option === 'ASAL' ? 'Asal' : 'Custom'}
              </button>
            );
          })}
        </div>
        <input
          id="resume-template"
          type="text"
          value={state.template}
          onChange={(e) => setState(prev => ({ ...prev, template: e.target.value.toUpperCase() }))}
          onBlur={() => setState(prev => ({ ...prev, template: prev.template.trim().toUpperCase() }))}
          className="w-full bg-surface border-2 border-transparent rounded-xl min-h-11 px-3 focus:outline-none focus:border-primary font-bold text-text transition-colors select-text text-base"
          placeholder={appLanguage === 'ms' ? 'Template lain? Taip di sini' : 'Type another template'}
        />
      </section>
    </div>
  );
}
