import type {ComponentProps} from 'react';
import {CadHomePage} from './pages/CadHomePage';
import './Workflow.css';

export function CadWorkflowHome(props:ComponentProps<typeof CadHomePage>){return <div className="cad-native-workflow cad-workflow-home"><CadHomePage {...props}/></div>;}
