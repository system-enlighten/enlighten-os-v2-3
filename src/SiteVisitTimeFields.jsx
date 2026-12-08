import React from 'react';

export default function SiteVisitTimeFields({value={},onChange,date,onDateChange,disabled=false}){
  return <fieldset className="site-visit-time-fields" disabled={disabled}>
    <legend>Actual site times (IST)</legend>
    {date!==undefined&&<label>Visit date
      <input type="date" required value={date} readOnly={!onDateChange} onChange={event=>onDateChange?.(event.target.value)}/>
    </label>}
    <label>Site check-in
      <input type="time" value={value.in||''} onChange={event=>onChange({...value,in:event.target.value})}/>
    </label>
    <label>Site check-out
      <input type="time" value={value.out||''} onChange={event=>onChange({...value,out:event.target.value})}/>
    </label>
  </fieldset>;
}
