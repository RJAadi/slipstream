import { describe, it, expect } from 'vitest';
import { rolesFor } from '../src/theme/roles.ts';
describe('roles.test.ts', () => {
    it('communication light primary = #0F6CBD', () => {
        // Communication preset uses brand ramp with key #0f6cbd
        const brandRamp = {
            10: '#061724',
            20: '#082338',
            30: '#0a2e4a',
            40: '#0c3b5e',
            50: '#0e4775',
            60: '#0f548c',
            70: '#115ea3',
            80: '#0f6cbd',
            90: '#2886de',
            100: '#479ef5',
            110: '#62abf5',
            120: '#77b7f7',
            130: '#96c6fa',
            140: '#b4d6fa',
            150: '#cfe4fa',
            160: '#ebf3fc',
        };
        const neutrals = {
            4: '#0a0a0a',
            8: '#141414',
            12: '#1f1f1f',
            14: '#242424',
            16: '#292929',
            20: '#333333',
            24: '#3d3d3d',
            26: '#424242',
            38: '#616161',
            40: '#666666',
            68: '#adadad',
            82: '#d1d1d1',
            84: '#d6d6d6',
            88: '#e0e0e0',
            90: '#e6e6e6',
            92: '#ebebeb',
            94: '#f0f0f0',
            96: '#f5f5f5',
            98: '#fafafa',
            100: '#ffffff',
        };
        const roles = rolesFor(brandRamp, neutrals, 'light', false);
        expect(roles['--md-sys-color-primary']).toBe('#0f6cbd');
    });
});
