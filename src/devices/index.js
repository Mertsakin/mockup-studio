import {buildBrowser} from './browser.js';
import {buildCustom} from './custom.js';
import {buildFoldable,buildWideFold} from './foldable.js';
import {buildLaptop} from './laptop.js';
import {buildModel} from './model.js';
import {buildMonitor} from './monitor.js';
import {buildPage} from './page.js';
import {buildPhone} from './phone.js';
import {buildTablet} from './tablet.js';

const BUILDERS={phone:buildPhone,foldable:buildFoldable,widefold:buildWideFold,tablet:buildTablet,laptop:buildLaptop,monitor:buildMonitor,browser:buildBrowser,page:buildPage,custom:buildCustom,model:buildModel};

export {BUILDERS};
