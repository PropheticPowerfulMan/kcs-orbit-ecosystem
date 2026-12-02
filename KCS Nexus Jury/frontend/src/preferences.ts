/** Browser storage can be disabled or full; visual preferences must never prevent sign-in. */
export function readPreference(key:string){try{return localStorage.getItem(key)}catch{return null}}
export function writePreference(key:string,value:string){try{localStorage.setItem(key,value)}catch{/* Continue with the current in-memory preference. */}}
